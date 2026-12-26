import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

/**
 * One row per Gmail account that was EVER connected, kept after disconnecting.
 * Google's limit for unverified apps counts people over the whole lifetime of
 * the project, so removing a connection doesn't free a place.
 */
export interface IGmailGrant extends Document {
  _id: Types.ObjectId;
  /** Hash of the address: enough to count it once, without keeping it. */
  accountHash: string;
  /** Who connected it, so they can always reconnect. */
  user: Types.ObjectId;
  createdAt: Date;
}

const GmailGrantSchema = new Schema<IGmailGrant>(
  {
    accountHash: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "gmail_grants" }
);

export const GmailGrant: Model<IGmailGrant> =
  mongoose.models.GmailGrant || mongoose.model<IGmailGrant>("GmailGrant", GmailGrantSchema);

export default GmailGrant;
