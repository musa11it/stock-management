import { beforeAll } from 'vitest';
import { basePrisma } from '../config/database';
import { setTestFallbackCompany } from '../config/tenant';
import { createCompanyDefaults } from '../services/company.service';

// Every test that calls a service directly works inside one shared test company, as a request
// would. Isolation between companies is tested separately in company-isolation.test.ts.
beforeAll(async () => {
  const email = 'test-company@example.invalid';
  const company = (await basePrisma.company.findUnique({ where: { email } })) ?? (await basePrisma.company.create({ data: { name: 'Test Company', email } }));
  await createCompanyDefaults(basePrisma, company.id);
  setTestFallbackCompany(company.id);
});
