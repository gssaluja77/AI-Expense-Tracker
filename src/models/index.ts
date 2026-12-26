/**
 * Model barrel — import side-effects guarantee that every Mongoose model is
 * registered on the active connection before queries run. This is important
 * in Next.js where individual route handlers may only import a subset.
 */

export { default as User } from "./User";
export { default as Transaction } from "./Transaction";
export { default as Category } from "./Category";
export { default as Budget } from "./Budget";
export { default as Subscription } from "./Subscription";
export { default as RateCounter } from "./RateCounter";
export { default as ChatConversation } from "./ChatConversation";
export { default as EmailConnection } from "./EmailConnection";
export { default as ImportedEmail } from "./ImportedEmail";
export { default as SplitContact } from "./SplitContact";
export { default as CountingRule } from "./CountingRule";
export { default as GmailGrant } from "./GmailGrant";
