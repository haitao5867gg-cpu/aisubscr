import { isIP } from "node:net";
import { z } from "zod";
import { internationalNumber, resourceId } from "./registration";
import { money, unit } from "../payment-accounts";
import { businessDate } from "./shared";

const status = z.enum(["ACTIVE", "RISK", "DISABLED"]);
const version = { id: resourceId, version: z.number().int().nonnegative() };
const text = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((v) => !/[\p{Cc}]/u.test(v) && !/(?:\d[ -]?){12}/.test(v));
const expiresOn = z.iso.date().nullable();
const ip = {
  provider: text.nullable(),
  region: text.nullable(),
  status,
  expiresOn,
  protocol: z.enum(["HTTP", "HTTPS", "SOCKS5", "VPN", "OTHER"]).nullable(),
  host: z
    .string()
    .trim()
    .max(253)
    .refine((v) => Boolean(isIP(v)) || /^(?:[a-z0-9-]+\.)*[a-z0-9-]+$/i.test(v))
    .nullable(),
  port: z.number().int().min(1).max(65535).nullable(),
  note: z
    .string()
    .trim()
    .max(320)
    .refine((v) => !v.includes("://") && !v.includes("@"))
    .nullable(),
};
const phone = { label: text, region: text, expiresOn, status };
const recovery = {
  capacity: z.number().int().min(1).max(1000),
  status: z.enum(["PENDING", "ACTIVE", "RISK", "DISABLED"]),
};
const card = {
  label: text,
  issuer: text.nullable(),
  status,
  network: z.enum(["Visa", "Mastercard", "Amex", "UnionPay", "JCB", "Discover", "Other"]),
  expiresOn: z
    .string()
    .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/)
    .nullable(),
};
const positive = money.refine((v) => /[1-9]/.test(v));
const gift = {
  fundingCardId: resourceId.nullable(),
  region: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  amount: positive,
  currency: unit,
  purchasedOn: z.iso.date().refine((v) => v <= businessDate()),
  cost: money.nullable(),
  costCurrency: unit.nullable(),
  status: z.enum(["AVAILABLE", "HOLD", "VOID"]),
};

export const resourceMutation = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("ip.create"),
    ...ip,
    address: z
      .string()
      .trim()
      .max(45)
      .refine((v) => !v.includes("%") && Boolean(isIP(v)))
      .transform((v) => (isIP(v) === 6 ? new URL("http://[" + v + "]").hostname.slice(1, -1) : v)),
  }),
  z.strictObject({ op: z.literal("ip.edit"), ...ip, ...version }),
  z.strictObject({
    op: z.literal("ip.backfill"),
    ...version,
    records: z
      .array(
        z.strictObject({
          target: z.enum(["mailbox", "ai_account", "payment_account"]),
          id: resourceId,
          updatedAt: z.iso.datetime(),
        }),
      )
      .min(1)
      .max(50),
  }),
  z.strictObject({
    op: z.literal("ip.correct"),
    target: z.enum(["mailbox", "ai_account", "payment_account"]),
    id: resourceId,
    updatedAt: z.iso.datetime(),
    registrationIpId: resourceId.nullable(),
  }),
  z.strictObject({ op: z.literal("phone.create"), ...phone, number: internationalNumber }),
  z.strictObject({ op: z.literal("phone.edit"), ...phone, ...version }),
  z.strictObject({ op: z.literal("phone.reveal"), id: resourceId }),
  z.strictObject({
    op: z.literal("recovery.create"),
    ...recovery,
    email: z.string().trim().toLowerCase().max(180).pipe(z.email()),
  }),
  z.strictObject({ op: z.literal("recovery.edit"), ...recovery, ...version }),
  z.strictObject({ op: z.literal("card.create"), ...card, lastFour: z.string().regex(/^\d{4}$/) }),
  z.strictObject({ op: z.literal("card.edit"), ...card, ...version }),
  z.strictObject({
    op: z.literal("gift.create"),
    ...gift,
    code: z
      .string()
      .trim()
      .max(150)
      .refine((v) => /^[A-Za-z0-9]{6,100}$/.test(v.replace(/[ -]/g, ""))),
  }),
  z.strictObject({ op: z.literal("gift.edit"), ...gift, ...version }),
  z.strictObject({ op: z.literal("gift.reveal"), id: resourceId }),
  z.strictObject({
    op: z.literal("gift.redeem"),
    ...version,
    accountId: resourceId,
    accountVersion: z.iso.datetime(),
    mode: z.enum(["CREDIT", "HISTORY"]),
    redeemedAt: z.iso.datetime().refine((v) => Date.parse(v) <= Date.now() + 60000),
  }),
]);
export type Mutation = z.infer<typeof resourceMutation>;
export type Operation<T extends Mutation["op"]> = Extract<Mutation, { op: T }>;
