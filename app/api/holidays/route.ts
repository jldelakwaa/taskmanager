import { loadHolidayCalendar } from "@/lib/ph-holidays.mjs";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawYear = params.get("year") || "";
  if (!/^\d{4}$/.test(rawYear) || Number(rawYear) < 2000 || Number(rawYear) > 2100)
    return Response.json({ message: "Choose a year between 2000 and 2100." }, { status: 400 });
  const force = params.get("refresh") === "1";
  const data = await loadHolidayCalendar(Number(rawYear), { force });
  return Response.json(data, { headers: { "Cache-Control": force || data.stale ? "no-store" : "public, max-age=0, s-maxage=300, stale-while-revalidate=3600" } });
}
