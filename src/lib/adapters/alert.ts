import type { AlertReason } from "@/lib/rulebook";

export interface AlertInput {
  checkInId: string;
  reason: AlertReason;
  message: string;
}

export interface AlertReceipt {
  delivered: boolean;
  mode: "live" | "mock";
  reason: AlertInput["reason"];
}

export interface AlertAdapter {
  mode: "live" | "mock";
  sendAlert(input: AlertInput): Promise<AlertReceipt>;
}

export interface AlertEnv {
  DISCORD_WEBHOOK_URL?: string;
}

export function createAlertAdapter(
  env: AlertEnv = { DISCORD_WEBHOOK_URL: process.env.DISCORD_WEBHOOK_URL },
): AlertAdapter {
  const webhookUrl = env.DISCORD_WEBHOOK_URL;

  if (webhookUrl) {
    return {
      mode: "live",
      async sendAlert(input) {
        const res = await fetch(webhookUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            content: `**MOM Alert (${input.reason})** [${input.checkInId}]: ${input.message}`,
          }),
        });
        return {
          delivered: res.ok,
          mode: "live",
          reason: input.reason,
        };
      },
    };
  }

  return {
    mode: "mock",
    async sendAlert(input) {
      return {
        delivered: true,
        mode: "mock",
        reason: input.reason,
      };
    },
  };
}
