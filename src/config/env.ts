import 'dotenv/config';
import { type AppEnv, parseEnv } from './env.parser.js';

export type { AppEnv };
export { parseEnv };

export const env: AppEnv = parseEnv(process.env);
