import dotenv from "dotenv";
import mongoose from "mongoose";
import { User } from "../src/models/user.model.js";

dotenv.config();

if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is required. Configure backend/.env first.");
  process.exit(1);
}

if (!process.argv.includes("--confirm")) {
  console.error("This migration permanently removes old integration data. Back up the database, review passwordless accounts, then rerun with -- --confirm.");
  process.exit(1);
}

// Run only after taking a database backup. Historical audit records are kept.
const oldCollections = [
  "googleoauthstates",
  "githubinstallstates",
  "githubinstallations",
  "githubprojectinstallations",
  "githubrepositorylinks",
  "githubdeployments",
  "githubwebhookdeliveries",
];

try {
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false });

  // Do not strand accounts that have no email/password login. Add a secure
  // password-recovery flow or resolve these accounts before running cleanup.
  const passwordlessAccounts = await User.collection.countDocuments({
    $or: [
      { password: { $exists: false } },
      { password: null },
      { password: "" },
    ],
  });
  if (passwordlessAccounts > 0) {
    throw new Error(
      `${passwordlessAccounts} account(s) have no local password. Resolve them through a secure password setup process before removing the old login data.`
    );
  }

  // Remove the old provider identity field and revoke existing sessions so
  // every user signs in again through the retained email/password flow.
  await User.collection.updateMany(
    {},
    {
      $unset: { googleId: "", refreshToken: "" },
      $inc: { authVersion: 1 },
    }
  );
  const userIndexes = await User.collection.indexes();
  if (userIndexes.some((index) => index.name === "google_id_unique")) {
    await User.collection.dropIndex("google_id_unique");
  }

  const existingCollections = await mongoose.connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();
  const existingNames = new Set(existingCollections.map((collection) => collection.name));
  const droppedCollections = [];

  for (const name of oldCollections) {
    if (!existingNames.has(name)) continue;
    await mongoose.connection.db.dropCollection(name);
    droppedCollections.push(name);
  }

  console.log("Legacy integration data cleanup completed.");
  console.log("Existing sessions revoked; users must sign in again with email and password.");
  console.log(`Unused collections dropped: ${droppedCollections.length}`);
  console.log("Historical append-only audit records were retained.");
} catch (error) {
  console.error("Legacy data cleanup failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
