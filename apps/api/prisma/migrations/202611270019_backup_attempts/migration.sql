ALTER TABLE "job_runs" ADD COLUMN "scheduledDay" TEXT;
CREATE INDEX "job_runs_scheduledDay_startedAt_idx" ON "job_runs"("scheduledDay", "startedAt");
