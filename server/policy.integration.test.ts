import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { createMerchantForUser, getUserByOpenId, upsertUser } from "./db";
import type { TrpcContext } from "./_core/context";

const hasDatabase = Boolean(process.env.DATABASE_URL);

function context(merchantId: number, userId = 9001): TrpcContext {
  return {
    user: { id: userId, openId: `policy-admin-${Date.now()}`, name: "Policy Admin", email: "policy-admin@example.com", loginMethod: "test", role: "admin", merchantId, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("Team and Rules admin integration", () => {
  it.skipIf(!hasDatabase)("creates and reads a persisted invitation for an admin", async () => {
    const merchant = await createMerchantForUser(9001, `Policy Test ${Date.now()}`, "Retail");
    expect(merchant.persisted).toBe(true);
    expect(merchant.merchantId).toBeTruthy();
    const caller = appRouter.createCaller(context(merchant.merchantId!));
    const result = await caller.team.invite({ email: `invite-${Date.now()}@example.com`, role: "analyst" });
    expect(result.success).toBe(true);
    expect(result.token).toHaveLength(64);
    const invitations = await caller.team.invitations();
    expect(invitations.some(invitation => invitation.email === result.email)).toBe(true);
  });

  it.skipIf(!hasDatabase)("reads members and persists a valid role update for an admin", async () => {
    await upsertUser({ openId: "policy-role-admin", name: "Policy Admin", email: "policy-role@example.com", role: "admin" });
    const admin = await getUserByOpenId("policy-role-admin");
    expect(admin?.id).toBeTruthy();
    const merchant = await createMerchantForUser(admin!.id, `Role Test ${Date.now()}`, "Retail");
    expect(merchant.persisted).toBe(true);
    const caller = appRouter.createCaller(context(merchant.merchantId!, admin!.id));
    const members = await caller.team.members();
    expect(Array.isArray(members)).toBe(true);
    const result = await caller.team.updateRole({ memberId: admin!.id, role: "analyst" });
    expect(result.success).toBe(true);
  });

  it.skipIf(!hasDatabase)("persists and reads a valid fraud rule for an admin", async () => {
    const merchant = await createMerchantForUser(9001, `Rules Test ${Date.now()}`, "Retail");
    expect(merchant.persisted).toBe(true);
    const caller = appRouter.createCaller(context(merchant.merchantId!));
    const result = await caller.rules.updateFraud({ name: "Production policy", lowThreshold: 34, reviewThreshold: 70, customerHistoryWeight: 35, frequencyWeight: 25, valueWeight: 15, crossAccountWeight: 15, temporalWeight: 10 });
    expect(result.success).toBe(true);
    const rule = await caller.rules.fraud();
    expect(rule?.name).toBe("Production policy");
  });
});
