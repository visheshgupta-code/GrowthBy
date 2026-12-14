import "server-only";
import type { SnapshotProvider } from "./contracts";
import { demoCase } from "./demo";

const snapshots: SnapshotProvider = {
  async list() {
    return [demoCase];
  },
};

export const listCases = () => snapshots.list();
