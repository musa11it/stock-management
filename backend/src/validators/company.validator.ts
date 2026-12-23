import { z } from 'zod';

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
// A small image embedded as a data: URL (PNG, JPEG or WebP), at most ~300 KB once encoded.
const logo = z
  .string()
  .max(400_000, 'The logo is too large - use an image under 300 KB')
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'The logo must be a PNG, JPEG or WebP image')
  .nullable()
  .optional();

const profile = {
  name: optionalText(150),
  phone: optionalText(40),
  address: optionalText(300),
  tin: optionalText(40),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, 'Use a 3-letter currency code such as RWF or USD').nullable().optional().or(z.literal('')),
  logo,
};

export const createCompanySchema = z.object({
  body: z.object({
    ...profile,
    email: z.string().trim().email('A valid email is required'),
    password: z.string().min(8, 'The password must be at least 8 characters').max(128),
  }),
  query: z.any().optional(),
  params: z.any().optional(),
});

export const updateCompanySchema = z.object({
  body: z.object({
    ...profile,
    email: z.string().trim().email('A valid email is required').optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const deleteCompanySchema = z.object({
  body: z.object({ confirmEmail: z.string().min(1, 'Type the company email to confirm') }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const listCompaniesSchema = z.object({
  query: z.object({ search: z.string().optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional() }).passthrough(),
  body: z.any().optional(),
  params: z.any().optional(),
});
