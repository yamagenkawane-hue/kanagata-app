import { z } from "zod";
import { userIdSchema } from "./login-user.ts";
import { newPassword } from "./password-change.ts";

const profile = {
  name: z.string().trim().min(1).max(120),
  expected: z.number().int().positive(),
};
export const operatorRegistration = z.strictObject(profile).transform(input =>
  ({ ...input, role: "operator" as const, initial: false as const }));

export const promotionSchema = z.strictObject({
  ...profile,
  operatorId: z.string().uuid(),
  active: z.boolean(),
  userId: userIdSchema,
  password: newPassword,
  confirmation: z.string().max(128),
}).refine(input => input.password === input.confirmation, "確認用パスワードが一致しません。");
