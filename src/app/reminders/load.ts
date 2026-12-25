import { WORKSPACE_ID } from "@/lib/appConfig";
import { supabase } from "@/lib/supabaseClient";
import { book } from "../cards/model";
import { reminders, type Reminder } from "./model";

/** Reads everything the reminder list needs. Throws when bills or cards cannot be read. */
export async function loadReminders(day: string): Promise<{ rows: Reminder[]; warning: string }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !WORKSPACE_ID) throw Error();
  const [response, result] = await Promise.all([
    fetch(
      "/api/bills?" +
        new URLSearchParams({ workspace_id: WORKSPACE_ID, scope: "reminders" }),
      { cache: "no-store" },
    ),
    supabase
      .from("card_books")
      .select("bills")
      .eq("owner", user.id)
      .maybeSingle(),
  ]);
  const data = await response.json();
  if (!response.ok || !Array.isArray(data.data) || result.error) throw Error();
  let custom = {},
    warning = "";
  try {
    custom =
      JSON.parse(
        localStorage.getItem("familytool.rewards.v1." + user.id + ".rules") ||
          "{}",
      ) || {};
  } catch {
    warning = "無法讀取此裝置的自訂規則。";
  }
  return {
    rows: reminders(day, data.data, book.parse(result.data?.bills ?? []), custom),
    warning,
  };
}
