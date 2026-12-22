import { z } from "zod";

export const newPassword = z.string().min(8, "新しいパスワードは8文字以上で入力してください。")
  .max(128).refine(value => new TextEncoder().encode(value).length <= 72,
    "新しいパスワードはUTF-8で72バイト以内にしてください。");

export const passwordChangeSchema = z.strictObject({
  currentPassword: z.string().min(1, "現在の管理者パスワードを入力してください。").max(1024),
  newPassword,
  confirmation: z.string().max(128),
  operatorId: z.string().uuid().optional(),
}).refine(input => input.newPassword === input.confirmation, "確認用パスワードが一致しません。")
  .refine(input => input.newPassword !== input.currentPassword,
    "現在の管理者パスワードとは異なるパスワードを入力してください。");

export type PasswordChange = z.infer<typeof passwordChangeSchema>;
