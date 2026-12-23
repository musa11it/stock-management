import type { Company } from '@/types';

export const companyLabel = (c: Pick<Company, 'name' | 'email'>) => c.name || c.email;
