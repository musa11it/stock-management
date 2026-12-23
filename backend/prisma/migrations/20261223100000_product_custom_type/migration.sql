-- A company can name its own product types (e.g. "Spare parts"); nullable, nothing existing changes.
ALTER TABLE "products" ADD COLUMN "customType" TEXT;
