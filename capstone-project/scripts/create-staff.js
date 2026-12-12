import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

import { SQLiteRepository } from "../src/data/sqlite-repository.js";
import { hashPassword } from "../src/security/passwords.js";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));

const dbPath =
  process.env.TICKETING_DB_PATH ||
  resolve(projectRoot, "data", "event-ticketing.sqlite");

function askHiddenPassword() {
  const result = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "$secure = Read-Host 'Enter staff password' -AsSecureString; " +
        "$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure); " +
        "try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } " +
        "finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }",
    ],
    { encoding: "utf8", windowsHide: false },
  );

  if (result.status !== 0) {
    throw new Error("Password entry failed or was cancelled.");
  }

  const password = result.stdout.replace(/\r?\n$/, "");

  if (!password) {
    throw new Error("Password cannot be empty.");
  }

  return password;
}

const repository = new SQLiteRepository({ dbPath });
const rl = createInterface({ input: stdin, output: stdout });

try {
  console.log("\nGatherly - Development Staff Account Setup\n");

  const fullName = (await rl.question("Staff name: ")).trim();
  const email = (await rl.question("Staff email: ")).trim().toLowerCase();

  if (!fullName || !email) {
    throw new Error("Name and email are required.");
  }

  rl.close();

  console.log("\nA separate hidden password prompt will open.");
  const password = askHiddenPassword();
  const passwordHash = await hashPassword(password);

  const user = await repository.createUser({
    fullName,
    email,
    role: "staff",
    passwordHash,
  });

  console.log("\nStaff account created successfully.");
  console.log(`Name: ${user.fullName}`);
  console.log(`Email: ${user.email}`);
  console.log(`Role: ${user.role}`);
} catch (error) {
  console.error("\nCould not create staff account:", error.message);
  process.exitCode = 1;
} finally {
  rl.close();
  repository.close();
}
