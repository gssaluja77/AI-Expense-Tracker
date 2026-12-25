import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { DraftTransaction } from "@/types/draft-transaction";

/**
 * One row per email the Gmail sync has looked at. Makes sync idempotent
 * (a message is never processed twice) and backs the review inbox.
 *
 * Privacy: we keep only the sender, subject, date and a short snippet —
 * never the full message body.
 */
export type ImportedEmailStatus =
  | "imported" // a transaction was created automatically
  | "needs_review" // looks like a transaction, user must confirm
  | "approved" // user confirmed from the review inbox
  | "dismissed" // user rejected it
  | "skipped" // not a transaction (newsletter, OTP, promo…)
  | "error";

export type ImportedEmailKind =
  | "card_alert"
  | "upi_alert"
  | "bank_alert"
  | "receipt"
  | "subscription"
  | "bill"
  | "refund"
  | "income"
  | "other";

export interface IImportedEmail extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  connection: Types.ObjectId;
  messageId: string;
  threadId?: string;
  from?: string;
  subject?: string;
  snippet?: string;
  receivedAt: Date;
  status: ImportedEmailStatus;
  kind?: ImportedEmailKind;
  reason?: string;
  confidence?: number;
  draft?: DraftTransaction & {
    isSubscription?: boolean;
    frequency?: "weekly" | "monthly" | "quarterly" | "yearly";
    cardLast4?: string;
    insideWallet?: boolean;
  };
  duplicateOf?: Types.ObjectId;
  /** Payment reference numbers in the email, for spotting duplicates. */
  refs?: string[];
  transaction?: Types.ObjectId;
  extractor?: "ai" | "rules";
  createdAt: Date;
  updatedAt: Date;
}

const ImportedEmailSchema = new Schema<IImportedEmail>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    connection: { type: Schema.Types.ObjectId, ref: "EmailConnection", required: true },
    messageId: { type: String, required: true },
    threadId: String,
    from: String,
    subject: String,
    snippet: String,
    receivedAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["imported", "needs_review", "approved", "dismissed", "skipped", "error"],
      required: true,
    },
    kind: String,
    reason: String,
    confidence: { type: Number, min: 0, max: 1 },
    draft: { type: Schema.Types.Mixed },
    duplicateOf: { type: Schema.Types.ObjectId, ref: "Transaction" },
    refs: { type: [String], default: undefined },
    transaction: { type: Schema.Types.ObjectId, ref: "Transaction" },
    extractor: { type: String, enum: ["ai", "rules"] },
  },
  { timestamps: true, collection: "imported_emails" }
);

ImportedEmailSchema.index({ user: 1, messageId: 1 }, { unique: true });
ImportedEmailSchema.index({ user: 1, status: 1, receivedAt: -1 });
ImportedEmailSchema.index({ user: 1, transaction: 1 });
ImportedEmailSchema.index({ user: 1, duplicateOf: 1 });

export const ImportedEmail: Model<IImportedEmail> =
  mongoose.models.ImportedEmail ||
  mongoose.model<IImportedEmail>("ImportedEmail", ImportedEmailSchema);

export default ImportedEmail;
