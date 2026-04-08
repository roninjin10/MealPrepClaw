/**
 * Simple cron scheduler using setInterval.
 *
 * Checks every 60 seconds whether it's time to trigger a workflow.
 * Stores last run time in SQLite to prevent double-triggers on restart.
 *
 * Schedule:
 *   - Friday 8:00 AM local  -> weekly-cycle workflow
 *   - Wednesday 8:00 AM local -> midweek-check workflow
 */

import { TIMEZONE } from "./config.ts";
import { dbAll, dbGet, dbRun } from "./db-utils.ts";
import { stmts, isSubscriptionActive } from "./db.ts";
import { triggerWorkflow } from "./gateway.ts";

// ── Configuration ───────────────────────────────────────────────────

const CHECK_INTERVAL_MS = 60_000; // 1 minute
interface CronJob {
  name: string;
  dayOfWeek: number; // 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat
  hour: number;
  minute: number;
  workflow: string;
  input: Record<string, unknown>;
}

const jobs: CronJob[] = [
  {
    name: "weekly-cycle",
    dayOfWeek: 5, // Friday
    hour: 8,
    minute: 0,
    workflow: "weekly-cycle",
    input: {},
  },
  {
    name: "midweek-check",
    dayOfWeek: 3, // Wednesday
    hour: 8,
    minute: 0,
    workflow: "midweek-check",
    input: {},
  },
];

// ── Helpers ─────────────────────────────────────────────────────────

function getLocalTime(): Date {
  // Use the timezone-aware date string to get local time components
  const now = new Date();
  const localStr = now.toLocaleString("en-US", { timeZone: TIMEZONE });
  return new Date(localStr);
}

function getDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function hasRunToday(jobName: string, dateKey: string): boolean {
  const row = dbGet(stmts.getCronState, "cron.hasRunToday", jobName) as { last_run_at: string } | null;
  if (!row) return false;
  return row.last_run_at === dateKey;
}

function markRun(jobName: string, dateKey: string): void {
  dbRun(stmts.upsertCronState, "cron.markRun", jobName, dateKey);
}

// ── Scheduler ───────────────────────────────────────────────────────

let intervalId: ReturnType<typeof setInterval> | null = null;

function checkJobs(): void {
  try {
    const localNow = getLocalTime();
    const currentDay = localNow.getDay();
    const currentHour = localNow.getHours();
    const currentMinute = localNow.getMinutes();
    const dateKey = getDateKey(localNow);

    for (const job of jobs) {
      if (
        currentDay === job.dayOfWeek &&
        currentHour === job.hour &&
        currentMinute >= job.minute &&
        currentMinute < job.minute + 5
      ) {
        if (!hasRunToday(job.name, dateKey)) {
          console.log(`[cron] Triggering "${job.name}" (${dateKey} ${currentHour}:${String(currentMinute).padStart(2, "0")})`);

          const input = { ...job.input };
          if (job.workflow === "weekly-cycle") {
            const nextMonday = new Date(localNow);
            const daysUntilMonday = (8 - currentDay) % 7 || 7;
            nextMonday.setDate(nextMonday.getDate() + daysUntilMonday);
            input.week_start = getDateKey(nextMonday);
          }

          const households = dbAll(
            stmts.getHouseholdIds,
            "cron.getHouseholdIds",
          ) as Array<{ household_id: string }>;
          let triggeredCount = 0;

          for (const { household_id } of households) {
            if (isSubscriptionActive(household_id)) {
              triggerWorkflow(job.workflow, { ...input, household_id }, household_id);
              triggeredCount += 1;
            } else {
              console.log(`[cron] Skipping ${job.name} for household ${household_id}: subscription inactive`);
            }
          }

          console.log(`[cron] ${job.name}: triggered for ${triggeredCount}/${households.length} households`);
          markRun(job.name, dateKey);
        }
      }
    }
  } catch (error) {
    console.error("[cron] Scheduler check failed:", error);
  }
}

export function startCronScheduler(): void {
  console.log("[cron] Starting scheduler (checking every 60s)");
  console.log(`[cron] Timezone: ${TIMEZONE}`);
  console.log("[cron] Scheduled jobs:");
  for (const job of jobs) {
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    console.log(`  - ${job.name}: ${dayNames[job.dayOfWeek]} at ${job.hour}:${String(job.minute).padStart(2, "0")}`);
  }

  // Check immediately on start
  checkJobs();

  // Then check every minute
  intervalId = setInterval(checkJobs, CHECK_INTERVAL_MS);
}

export function stopCronScheduler(): void {
  if (intervalId !== null) {
    clearInterval(intervalId);
    intervalId = null;
    console.log("[cron] Scheduler stopped");
  }
}
