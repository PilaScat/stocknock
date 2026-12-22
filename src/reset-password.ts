import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { Access } from "./access/access.js";
import { systemClock } from "./clock.js";
import { openDatabase } from "./db/database.js";

const db = openDatabase(join(process.env.DATA_DIR ?? "/data", "stocknock.db"));
const access = new Access(db, systemClock);
if (access.hasAdmin()) {
  const password = randomBytes(12).toString("base64url");
  await access.change(password);
  process.stdout.write(`New password: ${password}\n`);
} else {
  process.stdout.write("No password yet: open the app to create it\n");
}
db.close();
