import { NextResponse, type NextRequest } from "next/server";
import { Types } from "mongoose";
import { getCurrentUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Transaction } from "@/models/Transaction";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLUMNS = [
  "date", "type", "counted", "amount", "currency", "baseAmount", "baseCurrency", "category",
  "merchant", "description", "paymentMethod", "source", "tags", "notes",
] as const;

/**
 * `GET /api/export?format=csv|json&from=YYYY-MM-DD&to=YYYY-MM-DD`
 * Downloads the signed-in user's transactions.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const params = req.nextUrl.searchParams;
  const format = params.get("format") === "json" ? "json" : "csv";
  const filter: Record<string, unknown> = {
    user: new Types.ObjectId(user.appUserId),
    deleted: { $ne: true },
  };
  const date: Record<string, Date> = {};
  const from = params.get("from");
  const to = params.get("to");
  if (from && !Number.isNaN(Date.parse(from))) date.$gte = new Date(from);
  if (to && !Number.isNaN(Date.parse(to))) date.$lte = new Date(`${to}T23:59:59.999Z`);
  if (Object.keys(date).length) filter.date = date;

  await connectToDatabase();
  const docs = await Transaction.find(filter).sort({ date: -1 }).select([...COLUMNS, "uncounted"].join(" ")).lean();

  const rows = docs.map((d) => ({
    date: new Date(d.date).toISOString().slice(0, 10),
    // Entries left out of the totals keep their real type here.
    type: d.uncounted?.was ?? d.type,
    counted: d.type === "transfer" ? "no" : "yes",
    amount: d.amount,
    currency: d.currency,
    baseAmount: d.baseAmount,
    baseCurrency: d.baseCurrency,
    category: d.category,
    merchant: d.merchant ?? "",
    description: d.description ?? "",
    paymentMethod: d.paymentMethod ?? "",
    source: d.source,
    tags: (d.tags ?? []).join(";"),
    notes: d.notes ?? "",
  }));

  const stamp = new Date().toISOString().slice(0, 10);
  if (format === "json") {
    return new NextResponse(JSON.stringify(rows, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="trackflow-${stamp}.json"`,
      },
    });
  }

  const csv = [
    COLUMNS.join(","),
    ...rows.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(",")),
  ].join("\r\n");
  // BOM so Excel opens UTF-8 (₹, accents) correctly.
  return new NextResponse(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="trackflow-${stamp}.csv"`,
    },
  });
}

function csvCell(value: unknown): string {
  let s = String(value ?? "");
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
