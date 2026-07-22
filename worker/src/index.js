import readings from "../../data/readings-plan.json" with { type: "json" };
import announcements from "../../data/announcements-2026.json" with { type: "json" };
import { createWorker } from "./api.js";

export default createWorker({ plan: readings.plan, announcements: announcements.announcements });
