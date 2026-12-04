/**
 * The line server jobs wait in: a Cloud Tasks queue that hands the worker at most as many jobs at a
 * time as the pool is wide (infra/main.tf sets the width; docs/specs/f14-word-to-pdf.md §2). A task
 * is named after its job, so a job can be queued once and taken out again by name.
 */
import type { Gcp } from "./gcp";

export interface JobQueue {
  /** Queues the job for the worker. Queuing the same job twice is one task. */
  add(id: string): Promise<void>;
  /** Takes the job out of the line. Not in it (never queued, already running, done) is fine. */
  remove(id: string): Promise<void>;
}

export type QueueConfig = {
  env: "staging" | "prod";
  /** The worker's address: tasks are sent to `<workerUrl>/run`. */
  workerUrl: string;
};

/** The names the web service and infra/main.tf agree on. */
export const queueNames = (env: string, project: string) => ({ queue: `jobs-${env}`, invoker: `jobs-invoker@${project}.iam.gserviceaccount.com` });

export function taskQueue({ env, workerUrl }: QueueConfig, gcp: Gcp): JobQueue {
  const tasks = async () => `https://cloudtasks.googleapis.com/v2/projects/${await gcp.project()}/locations/${await gcp.region()}/queues/${queueNames(env, "").queue}/tasks`;
  return {
    async add(id) {
      const url = await tasks();
      const r = await gcp.call("POST", url, {
        body: {
          task: {
            name: `${url.slice("https://cloudtasks.googleapis.com/v2/".length)}/${id}`,
            // The worker may take its full time limit plus the upload and download around it.
            dispatchDeadline: "300s",
            httpRequest: {
              httpMethod: "POST",
              url: `${workerUrl}/run`,
              headers: { "Content-Type": "application/json" },
              body: Buffer.from(JSON.stringify({ env, id })).toString("base64"),
              // The worker is private: Cloud Tasks signs each call as the invoker account, the only one allowed in.
              oidcToken: { serviceAccountEmail: queueNames(env, await gcp.project()).invoker, audience: workerUrl },
            },
          },
        },
      });
      // 409: a task of this name exists (or just ran): the job is already queued.
      if (!r.ok && r.status !== 409) throw new Error(`tasks add: ${r.status}`);
    },

    async remove(id) {
      const r = await gcp.call("DELETE", `${await tasks()}/${id}`);
      if (!r.ok && r.status !== 404) throw new Error(`tasks remove: ${r.status}`);
    },
  };
}
