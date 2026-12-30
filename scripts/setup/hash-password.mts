// Prints an scrypt hash for DEMO_PASSWORD_HASH. Reads the password from DEMO_PASSWORD (env), never from argv,
// so it does not land in shell history. Run: npm run hash:password
import { hashPassword } from "../../src/server/auth/security";
const p = process.env.DEMO_PASSWORD;
if (!p) { console.error("Set DEMO_PASSWORD first."); process.exit(1); }
process.stdout.write(hashPassword(p));
