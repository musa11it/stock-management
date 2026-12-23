import { Prisma, PrismaClient } from '@prisma/client';
import { env } from './env';
import { currentTenant, testFallbackCompany } from './tenant';

/** Unscoped client: platform-level work only (companies, and creating a company's defaults). */
export const basePrisma = new PrismaClient({
  // Stock operations make several round trips; the 5s default is too tight for a remote database.
  transactionOptions: { maxWait: 10_000, timeout: 30_000 },
  log: ['error', 'warn'],
});

// ---------------------------------------------------------------------------------------------
// Company isolation. Every model with a companyId column (except User, scoped by hand in
// user.service.ts) is a company-owned table. For each query on one, inside a request that works
// in a company:
//   - reads, updates, deletes, counts and aggregates get `companyId = <company>` added to where;
//   - creates (also nested creates, createMany, connectOrCreate, upsert) get the company stamped.
// So a service can never read or change another company's rows, nor create rows without one.
// ---------------------------------------------------------------------------------------------

interface RelationInfo {
  model: string;
  /** true when this model holds the foreign key (a "belongs to" relation) */
  owning: boolean;
}

const relations = new Map<string, Map<string, RelationInfo>>();
const tenantModels = new Set<string>();
const optionalTenantModels = new Set<string>();

for (const model of Prisma.dmmf.datamodel.models) {
  const rel = new Map<string, RelationInfo>();
  for (const field of model.fields) {
    if (field.kind === 'object') rel.set(field.name, { model: field.type, owning: (field.relationFromFields ?? []).length > 0 });
  }
  relations.set(model.name, rel);
  const companyField = model.fields.find((f) => f.name === 'companyId');
  if (companyField && model.name !== 'User') {
    tenantModels.add(model.name);
    if (!companyField.isRequired) optionalTenantModels.add(model.name);
  }
}

export function isCompanyScopedModel(model: string): boolean {
  return tenantModels.has(model);
}

const WHERE_OPERATIONS = new Set([
  'findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany',
  'count', 'aggregate', 'groupBy', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert',
]);

type Data = Record<string, unknown>;
const isObject = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Prisma.Decimal);
const each = (v: unknown, fn: (x: Data) => Data): unknown => (Array.isArray(v) ? v.map((x) => (isObject(x) ? fn(x) : x)) : isObject(v) ? fn(v) : v);

/** Stamps the company on a record being created (when stampSelf) and on every nested create inside it. */
function stamp(model: string, data: unknown, companyId: string, stampSelf = true): unknown {
  return each(data, (record) => {
    const rel = relations.get(model) ?? new Map<string, RelationInfo>();
    const out: Data = { ...record };
    if (stampSelf && tenantModels.has(model) && out.companyId === undefined && out.company === undefined) {
      // Prisma takes either foreign-key scalars or relation objects for "belongs to" links, never both.
      const usesRelationObjects = Object.entries(out).some(([k, v]) => v !== undefined && rel.get(k)?.owning);
      if (usesRelationObjects) out.company = { connect: { id: companyId } };
      else out.companyId = companyId;
    }
    for (const [key, value] of Object.entries(out)) {
      const info = rel.get(key);
      if (info && isObject(value)) out[key] = stampNested(info.model, value, companyId);
    }
    return out;
  });
}

function stampNested(model: string, ops: Data, companyId: string): Data {
  const out: Data = { ...ops };
  if (out.create !== undefined) out.create = stamp(model, out.create, companyId);
  if (isObject(out.createMany)) out.createMany = { ...out.createMany, data: stamp(model, out.createMany.data, companyId) };
  if (out.connectOrCreate !== undefined) {
    out.connectOrCreate = each(out.connectOrCreate, (x) => ({ ...x, create: stamp(model, x.create, companyId) }));
  }
  if (out.upsert !== undefined) {
    out.upsert = each(out.upsert, (x) => ({ ...x, create: stamp(model, x.create, companyId), update: stamp(model, x.update, companyId, false) }));
  }
  if (out.update !== undefined) {
    out.update = each(out.update, (x) =>
      'data' in x && Object.keys(x).every((k) => k === 'data' || k === 'where')
        ? { ...x, data: stamp(model, x.data, companyId, false) }
        : (stamp(model, x, companyId, false) as Data),
    );
  }
  return out;
}

/** The company to scope to, or null for an intentionally unscoped (platform-level) query. */
function scopeFor(model: string): string | null {
  const tenant = currentTenant();
  if (tenant) return tenant.companyId;
  const fallback = testFallbackCompany();
  if (fallback) return fallback;
  if (env.isProduction && !optionalTenantModels.has(model)) {
    throw new Error(`Refusing an unscoped ${model} query: no company context`);
  }
  return null;
}

export const prisma = basePrisma.$extends({
  name: 'company-isolation',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (!tenantModels.has(model)) return query(args);
        const companyId = scopeFor(model);
        if (companyId === null) return query(args);

        const scoped = { ...(args as Data) };
        if (WHERE_OPERATIONS.has(operation)) scoped.where = { ...((scoped.where as Data | undefined) ?? {}), companyId };
        if (operation === 'create' || operation === 'createMany' || operation === 'createManyAndReturn') {
          scoped.data = stamp(model, scoped.data, companyId);
        }
        if (operation === 'update' || operation === 'updateMany') scoped.data = stamp(model, scoped.data, companyId, false);
        if (operation === 'upsert') {
          scoped.create = stamp(model, scoped.create, companyId);
          scoped.update = stamp(model, scoped.update, companyId, false);
        }
        return query(scoped as typeof args);
      },
    },
  },
  // Typed as the plain client so services and Prisma.TransactionClient keep working unchanged;
  // at runtime every call (transactions included) goes through the isolation above.
}) as unknown as PrismaClient;

export async function connectDatabase(): Promise<void> {
  await basePrisma.$connect();
}

export async function disconnectDatabase(): Promise<void> {
  await basePrisma.$disconnect();
}
