import type { Page } from 'puppeteer';
import { env } from '../../config/env.js';
import { portalBrowserPool, type PuppeteerBrowserPool } from './browserPool.js';
import {
  buildOfficialFullName,
  detectPortalChallenge,
  filterExactNameMatches,
  matchSelect2Option,
} from './portalMapper.js';
import type {
  PortalStudentRow,
  PortalVerificationResult,
  StudentPortalVerificationService,
} from './portalVerification.interface.js';

const STEP1_SEARCH_INPUT = 'input[placeholder="Search by student name"]';
const STEP1_SUBMIT_BUTTON = 'button[type="submit"].btn';
const STEP1_TABLE_ROWS = 'tbody > tr';
const STEP1_EMPTY_TEXT = 'No data available in table';

const STEP2_SELECT2_TRIGGER = 'span#select2-student_select-container';
const STEP2_SELECT2_INPUT = '.select2-container--open input.select2-search__field';
const STEP2_SELECT2_OPTIONS = 'li.select2-results__option--selectable';

function joinPortalUrl(pathname: string): string {
  const base = env.PORTAL_BASE_URL.replace(/\/$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${base}${cleanPath}`;
}

interface DomCellLike {
  textContent: string | null;
  querySelector(selector: string): { getAttribute(name: string): string | null } | null;
}

interface DomRowLike {
  querySelectorAll(selector: string): ArrayLike<DomCellLike>;
}

async function checkPageForChallenge(page: Page, statusCode: number): Promise<boolean> {
  const snippet = await page
    .evaluate(() => {
      const doc = (globalThis as { document?: { body?: { innerText?: string } } }).document;
      return doc?.body?.innerText?.slice(0, 1000) ?? '';
    })
    .catch(() => '');
  return detectPortalChallenge(page.url(), snippet, statusCode);
}

export class AstuPortalVerificationService implements StudentPortalVerificationService {
  constructor(private readonly pool: PuppeteerBrowserPool = portalBrowserPool) {}

  async verifyStudent(input: {
    submittedFullName: string;
    submittedStudentId: string;
  }): Promise<PortalVerificationResult> {
    const step1Url = joinPortalUrl(env.PORTAL_VERIFICATION_PATH);
    const step2Url = joinPortalUrl(env.PORTAL_ID_LOOKUP_PATH);

    try {
      return await this.pool.withPage(async (page) => {
        // ---------------------------------------------------------------------
        // Step 1: Verify Student Name & Retrieve Official Profile
        // ---------------------------------------------------------------------
        const step1Response = await page.goto(step1Url, { waitUntil: 'domcontentloaded' });
        const step1Status = step1Response?.status() ?? 0;

        if (await checkPageForChallenge(page, step1Status)) {
          return {
            ok: false,
            step1Matched: false,
            step2Matched: false,
            errorCode: 'PORTAL_CHALLENGE_DETECTED',
            errorMessage:
              'The ASTU portal requested additional verification or restricted access. Please try again later.',
            retryable: false,
            tripCircuitBreaker: true,
            rawDebug: { stage: 'step1', statusCode: step1Status },
          };
        }

        if (step1Status >= 500) {
          return {
            ok: false,
            step1Matched: false,
            step2Matched: false,
            errorCode: 'PORTAL_UNAVAILABLE',
            errorMessage: 'The ASTU portal is currently unavailable. Please try again later.',
            retryable: true,
            tripCircuitBreaker: true,
            rawDebug: { stage: 'step1', statusCode: step1Status },
          };
        }

        const hasSearchInput = await page
          .waitForSelector(STEP1_SEARCH_INPUT, { timeout: env.PORTAL_SELECTOR_TIMEOUT_MS })
          .then(() => true)
          .catch(() => false);

        if (!hasSearchInput) {
          return {
            ok: false,
            step1Matched: false,
            step2Matched: false,
            errorCode: 'PORTAL_LAYOUT_CHANGED',
            errorMessage: 'ASTU portal verification form could not be loaded.',
            retryable: false,
            tripCircuitBreaker: true,
            rawDebug: { stage: 'step1', reason: 'missing_search_input' },
          };
        }

        await page.click(STEP1_SEARCH_INPUT, { count: 3 });
        await page.keyboard.press('Backspace');
        await page.type(STEP1_SEARCH_INPUT, input.submittedFullName.trim());

        // Wait for either navigation reload or AJAX response triggered by submitting search
        const submitAction = Promise.allSettled([
          page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 8000 }),
          page.waitForResponse(
            (res) => res.url().includes('student_verification') && res.status() < 500,
            { timeout: 8000 },
          ),
        ]);
        await page.click(STEP1_SUBMIT_BUTTON);
        await submitAction;

        await page.waitForSelector(STEP1_TABLE_ROWS, { timeout: env.PORTAL_SELECTOR_TIMEOUT_MS });

        const rawRows = await page.$$eval(
          STEP1_TABLE_ROWS,
          (rows, emptyMarker) => {
            return rows
              .map((rawRow) => {
                const row = rawRow as unknown as DomRowLike;
                const cells = Array.from(row.querySelectorAll('td'));
                if (cells.length === 0) return null;
                const firstCellText = cells[0]?.textContent?.trim() ?? '';
                if (firstCellText === emptyMarker) return null;
                if (cells.length < 8) return { malformed: true as const, cellCount: cells.length };

                const img = cells[1]?.querySelector('img');
                return {
                  malformed: false as const,
                  photoUrl: img?.getAttribute('src') || null,
                  firstName: cells[2]?.textContent?.trim() ?? '',
                  fatherName: cells[3]?.textContent?.trim() ?? '',
                  grandfatherName: cells[4]?.textContent?.trim() ?? '',
                  department: cells[5]?.textContent?.trim() ?? '',
                  batch: cells[6]?.textContent?.trim() ?? '',
                  status: cells[7]?.textContent?.trim() ?? '',
                };
              })
              .filter((row): row is NonNullable<typeof row> => row !== null);
          },
          STEP1_EMPTY_TEXT,
        );

        const validRows: PortalStudentRow[] = rawRows
          .filter((row): row is Extract<typeof row, { malformed: false }> => !row.malformed)
          .map((row) => ({
            firstName: row.firstName,
            fatherName: row.fatherName,
            grandfatherName: row.grandfatherName,
            fullName: buildOfficialFullName(row.firstName, row.fatherName, row.grandfatherName),
            department: row.department,
            batch: row.batch,
            status: row.status,
            photoUrl: row.photoUrl && row.photoUrl !== 'N/A' ? row.photoUrl : null,
          }));

        if (rawRows.length > 0 && validRows.length === 0) {
          return {
            ok: false,
            step1Matched: false,
            step2Matched: false,
            errorCode: 'PORTAL_LAYOUT_CHANGED',
            errorMessage: 'Unexpected table structure on ASTU verification page.',
            retryable: false,
            tripCircuitBreaker: true,
            rawDebug: { stage: 'step1', reason: 'malformed_rows' },
          };
        }

        const exactMatches = filterExactNameMatches(validRows, input.submittedFullName);
        if (exactMatches.length === 0) {
          return {
            ok: false,
            step1Matched: false,
            step2Matched: false,
            errorCode: 'STUDENT_NAME_NOT_FOUND',
            errorMessage:
              'No exact student record matched the full name you provided. Enter your full 3-part official ASTU name.',
            retryable: false,
            tripCircuitBreaker: false,
            rawDebug: { stage: 'step1', returnedRowCount: validRows.length },
          };
        }

        // ---------------------------------------------------------------------
        // Step 2: Verify Student ID on /estudent/service_requests
        // ---------------------------------------------------------------------
        const step2Response = await page.goto(step2Url, { waitUntil: 'domcontentloaded' });
        const step2Status = step2Response?.status() ?? 0;

        if (await checkPageForChallenge(page, step2Status)) {
          return {
            ok: false,
            step1Matched: true,
            step2Matched: false,
            errorCode: 'PORTAL_CHALLENGE_DETECTED',
            errorMessage:
              'The ASTU e-student portal requested additional verification or restricted access. Please try again later.',
            retryable: false,
            tripCircuitBreaker: true,
            rawDebug: { stage: 'step2', statusCode: step2Status },
          };
        }

        if (step2Status >= 500) {
          return {
            ok: false,
            step1Matched: true,
            step2Matched: false,
            errorCode: 'PORTAL_UNAVAILABLE',
            errorMessage:
              'The ASTU e-student service request page is currently unavailable. Please try again later.',
            retryable: true,
            tripCircuitBreaker: true,
            rawDebug: { stage: 'step2', statusCode: step2Status },
          };
        }

        const hasSelect2 = await page
          .waitForSelector(STEP2_SELECT2_TRIGGER, { timeout: env.PORTAL_SELECTOR_TIMEOUT_MS })
          .then(() => true)
          .catch(() => false);

        if (!hasSelect2) {
          return {
            ok: false,
            step1Matched: true,
            step2Matched: false,
            errorCode: 'PORTAL_LAYOUT_CHANGED',
            errorMessage: 'Student ID lookup dropdown could not be loaded on ASTU portal.',
            retryable: false,
            tripCircuitBreaker: true,
            rawDebug: { stage: 'step2', reason: 'missing_select2_trigger' },
          };
        }

        const officialNameToSearch = exactMatches[0]!.fullName;
        await page.click(STEP2_SELECT2_TRIGGER);
        await page.waitForSelector(STEP2_SELECT2_INPUT, {
          timeout: env.PORTAL_SELECTOR_TIMEOUT_MS,
        });
        const searchInput = await page.$(STEP2_SELECT2_INPUT);
        if (!searchInput) {
          return {
            ok: false,
            step1Matched: true,
            step2Matched: false,
            errorCode: 'PORTAL_LAYOUT_CHANGED',
            errorMessage: 'Student ID search field could not be accessed.',
            retryable: false,
            tripCircuitBreaker: true,
          };
        }

        await searchInput.click({ count: 3 });
        await page.keyboard.press('Backspace');
        await searchInput.type(officialNameToSearch);

        const hasOptions = await page
          .waitForSelector(STEP2_SELECT2_OPTIONS, {
            visible: true,
            timeout: env.PORTAL_SELECTOR_TIMEOUT_MS,
          })
          .then(() => true)
          .catch(() => false);

        if (!hasOptions) {
          return {
            ok: false,
            step1Matched: true,
            step2Matched: false,
            errorCode: 'STUDENT_ID_NOT_FOUND',
            errorMessage:
              'Your name was found, but no Student ID entry appeared in the ASTU e-student portal.',
            retryable: false,
            tripCircuitBreaker: false,
          };
        }

        const optionTexts = await page.$$eval(STEP2_SELECT2_OPTIONS, (options) =>
          options.map((el) => el.textContent?.trim() ?? '').filter(Boolean),
        );
        await page.keyboard.press('Escape');

        const match = matchSelect2Option(
          optionTexts,
          officialNameToSearch,
          input.submittedStudentId,
        );

        if (match.ambiguous) {
          return {
            ok: false,
            step1Matched: true,
            step2Matched: false,
            errorCode: 'AMBIGUOUS_MATCH',
            errorMessage:
              'Multiple matching records were found for your name and ID. Please contact the Registrar.',
            retryable: false,
            tripCircuitBreaker: false,
            rawDebug: { stage: 'step2', nameMatchedOptionsCount: match.nameMatchedOptionsCount },
          };
        }

        if (!match.matchedStudentId) {
          return {
            ok: false,
            step1Matched: true,
            step2Matched: false,
            errorCode:
              match.nameMatchedOptionsCount === 0 ? 'STUDENT_ID_NOT_FOUND' : 'STUDENT_ID_MISMATCH',
            errorMessage:
              match.nameMatchedOptionsCount === 0
                ? 'Your name was found on the verification page, but no matching ID record was returned.'
                : 'The Student ID you entered does not match the official ASTU portal record for this name.',
            retryable: false,
            tripCircuitBreaker: false,
            rawDebug: {
              stage: 'step2',
              nameMatchedOptionsCount: match.nameMatchedOptionsCount,
            },
          };
        }

        const chosenRow = exactMatches[0]!;
        return {
          ok: true,
          step1Matched: true,
          step2Matched: true,
          student: {
            officialFullName: chosenRow.fullName,
            firstName: chosenRow.firstName,
            fatherName: chosenRow.fatherName,
            grandfatherName: chosenRow.grandfatherName,
            officialStudentId: match.matchedStudentId,
            departmentRaw: chosenRow.department,
            batchRaw: chosenRow.batch,
            statusRaw: chosenRow.status,
            photoUrl: chosenRow.photoUrl,
          },
        };
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Puppeteer error';
      const isBrowserLaunchError =
        /could not find chrome|failed to launch|enoent|executablepath|browser process/i.test(
          message,
        );

      console.error('[portal-verification] Attempt failed:', {
        step1Url,
        step2Url,
        isBrowserLaunchError,
        reason: message,
      });

      return {
        ok: false,
        step1Matched: false,
        step2Matched: false,
        errorCode: 'PORTAL_UNAVAILABLE',
        errorMessage: isBrowserLaunchError
          ? 'The verification browser is not available on this server. Please contact the administrator.'
          : 'Unable to reach the ASTU portal right now. Please try again later.',
        retryable: !isBrowserLaunchError,
        tripCircuitBreaker: true,
        rawDebug: { reason: message.slice(0, 300), isBrowserLaunchError },
      };
    }
  }
}
