import { jobs as signUps } from "../account/jobs";
import { jobs as signIns } from "../admin/jobs";
import { jobs as buyers } from "../buyer/jobs";
import { jobs as homes } from "../homes/jobs";
import { jobs as checks } from "../identity/jobs";
import { jobs as plans } from "../plans/jobs";
import { jobs as positions } from "../homes/positions";
import { jobs as invites } from "../invites/jobs";
import { jobs as letters } from "../loi/jobs";
import { jobs as tours } from "../messaging/jobs";
import { jobs as mail } from "../notify/jobs";
import { jobs as searches } from "../search/jobs";
import { jobs as uploads } from "../uploads/jobs";
import { jobs as verification } from "../verification/jobs";
import type { Job } from "./job";

/** Every job there is. The runner starts whichever are due, once a minute. */
export const JOBS: Job[] = [...invites, ...homes, ...positions, ...buyers, ...letters, ...tours, ...searches, ...verification, ...checks, ...plans, ...signIns, ...signUps, ...uploads, ...mail];
