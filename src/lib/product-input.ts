import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Dict } from "@/i18n";
import { isAllowedImageReference } from "./image-ref";

const imageUrl = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value === "" || isAllowedImageReference(value), { message: "image" });

const stockCount = z.number().int().min(0).max(1_000_000).nullable();

const fields = {
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(4000),
  priceCents: z.number().int().positive().max(100_000_000),
  isSubscription: z.boolean().optional(),
  usesAccountStock: z.boolean().optional(),
  accessDays: z.number().int().min(1).max(3660).nullable().optional(),
  deliveryMinutes: z.number().int().min(1).max(90 * 24 * 60).nullable().optional(),
  supportTerms: z.string().trim().min(1).max(1500).nullable().optional(),
  active: z.boolean().optional(),
  imageUrl: imageUrl.nullable().optional(),
  stock: stockCount.optional(),
  lowStockThreshold: z.number().int().min(0).max(1_000_000).optional(),
  sortOrder: z.number().int().min(-10_000).max(10_000).optional(),
};

export type ProductField = keyof typeof fields;
export type ProductFieldErrors = Partial<Record<ProductField, string>>;

export function productValidationError(error: z.ZodError, t: Dict) {
  const { required, invalid } = t.admin.productErrors;
  const fieldMessages = { ...invalid, imageUrl: t.admin.imageInvalid };
  const missingText: ProductFieldErrors = { name: required.name, description: required.description };
  const fieldErrors: ProductFieldErrors = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field !== "string" || !Object.hasOwn(fieldMessages, field)) continue;
    const key = field as keyof typeof fieldMessages;
    fieldErrors[key] ??= issue.code === "too_small" ? missingText[key] ?? fieldMessages[key] : fieldMessages[key];
  }
  return {
    error: fieldErrors.imageUrl ?? t.admin.invalidProduct,
    fieldErrors,
  };
}

export const productCreateSchema = z.object(fields);
export const productPatchSchema = z
  .object(fields)
  .partial()
  .extend({ expectedStock: stockCount.optional() })
  .refine(({ expectedStock, stock }) => expectedStock === undefined || stock !== undefined)
  .refine((value) => Object.keys(value).some((key) => key !== "expectedStock"), { message: "empty" });

export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type ProductPatchInput = z.infer<typeof productPatchSchema>;

export function productCreateData(input: ProductCreateInput): Prisma.ProductCreateInput {
  return {
    name: input.name,
    description: input.description,
    priceCents: input.priceCents,
    isSubscription: input.isSubscription ?? false,
    usesAccountStock: input.usesAccountStock ?? false,
    accessDays: input.accessDays ?? null,
    deliveryMinutes: input.deliveryMinutes ?? null,
    supportTerms: input.supportTerms ?? null,
    active: input.active ?? true,
    imageUrl: input.imageUrl ? input.imageUrl : null,
    stock: input.usesAccountStock ? 0 : input.stock ?? null,
    lowStockThreshold: input.lowStockThreshold ?? 5,
    sortOrder: input.sortOrder ?? 0,
  };
}

export function productPatchData(input: ProductPatchInput): Prisma.ProductUpdateInput {
  const data: Prisma.ProductUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description;
  if (input.priceCents !== undefined) data.priceCents = input.priceCents;
  if (input.isSubscription !== undefined) data.isSubscription = input.isSubscription;
  if (input.usesAccountStock !== undefined) data.usesAccountStock = input.usesAccountStock;
  if (input.accessDays !== undefined) data.accessDays = input.accessDays;
  if (input.deliveryMinutes !== undefined) data.deliveryMinutes = input.deliveryMinutes;
  if (input.supportTerms !== undefined) data.supportTerms = input.supportTerms;
  if (input.active !== undefined) data.active = input.active;
  if (input.imageUrl !== undefined) data.imageUrl = input.imageUrl ? input.imageUrl : null;
  if (input.usesAccountStock) data.stock = 0;
  else if (input.stock !== undefined) data.stock = input.stock;
  if (input.lowStockThreshold !== undefined) data.lowStockThreshold = input.lowStockThreshold;
  if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
  return data;
}

export function productSnapshot(product: {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  imageUrl: string | null;
  isSubscription: boolean;
  usesAccountStock: boolean;
  accessDays: number | null;
  deliveryMinutes: number | null;
  supportTerms: string | null;
  active: boolean;
  stock: number | null;
  lowStockThreshold: number;
  sortOrder: number;
}) {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    priceCents: product.priceCents,
    imageUrl: product.imageUrl,
    isSubscription: product.isSubscription,
    usesAccountStock: product.usesAccountStock,
    accessDays: product.accessDays,
    deliveryMinutes: product.deliveryMinutes,
    supportTerms: product.supportTerms,
    active: product.active,
    stock: product.stock,
    lowStockThreshold: product.lowStockThreshold,
    sortOrder: product.sortOrder,
  };
}
