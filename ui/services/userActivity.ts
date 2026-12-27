import type { Host } from "./host";

export const reportInput = (host: Host) => host.call<void>("user_activity");
