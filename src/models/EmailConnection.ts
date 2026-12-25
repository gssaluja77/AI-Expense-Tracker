import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

/**
 * A linked mailbox the app reads expense emails from. One per user per
 * provider. Tokens are stored AES-GCM encrypted (see lib/crypto/secrets).
 *
 * Only the `gmail.readonly` scope is requested — the app can never send,
 * delete or modify mail.
 */
export interface IEmailConnection extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  provider: "gmail";
  email: string;
  encryptedRefreshToken: string;
  encryptedAccessToken?: string;
  accessTokenExpiresAt?: Date;
  scope?: string;
  status: "active" | "error" | "revoked";
  lastError?: string;
  /** Messages received after this instant still need processing. */
  syncCursor: Date;
  lastSyncAt?: Date;
  /** Lease used to stop two syncs running at once. */
  syncLockedUntil?: Date;
  /** Sender addresses/domains the user asked us to ignore. */
  ignoredSenders: string[];
  /** Auto-import when the extraction confidence is at or above this. */
  autoImportThreshold: number;
  /** Where the first sync started importing from. */
  backfillFrom?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const EmailConnectionSchema = new Schema<IEmailConnection>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    provider: { type: String, enum: ["gmail"], required: true, default: "gmail" },
    email: { type: String, required: true, lowercase: true },
    encryptedRefreshToken: { type: String, required: true },
    encryptedAccessToken: String,
    accessTokenExpiresAt: Date,
    scope: String,
    status: { type: String, enum: ["active", "error", "revoked"], default: "active" },
    lastError: String,
    syncCursor: { type: Date, required: true },
    lastSyncAt: Date,
    syncLockedUntil: Date,
    ignoredSenders: { type: [String], default: [] },
    autoImportThreshold: { type: Number, default: 0.75, min: 0, max: 1 },
    backfillFrom: Date,
  },
  { timestamps: true, collection: "email_connections" }
);

EmailConnectionSchema.index({ user: 1, provider: 1 }, { unique: true });
EmailConnectionSchema.index({ status: 1, lastSyncAt: 1 });

export const EmailConnection: Model<IEmailConnection> =
  mongoose.models.EmailConnection ||
  mongoose.model<IEmailConnection>("EmailConnection", EmailConnectionSchema);

export default EmailConnection;
