import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { Building2, Pencil, Plus, Trash2, LogIn, PauseCircle, PlayCircle, Eye, EyeOff, ImagePlus, X } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { companyService, imageFileToLogo } from '@/services/company.service';
import { companySelection } from '@/lib/companySelection';
import { getErrorMessage } from '@/lib/apiClient';
import type { Company } from '@/types';
import { CompanyLogo } from '@/components/common/CompanyLogo';
import { companyLabel } from '@/lib/companyLabel';

const optional = (max: number) => z.string().trim().max(max).optional();
const baseSchema = z.object({
  name: optional(150),
  email: z.string().trim().email('A valid email is required'),
  phone: optional(40),
  address: optional(300),
  tin: optional(40),
  currency: z
    .string()
    .trim()
    .regex(/^([A-Za-z]{3})?$/, 'Use a 3-letter code such as RWF or USD')
    .optional(),
});
const createSchema = baseSchema.extend({
  password: z.string().min(8, 'At least 8 characters').max(128),
});
type FormValues = z.infer<typeof createSchema>;

export default function CompaniesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [modal, setModal] = useState<{ company?: Company } | null>(null);
  const [created, setCreated] = useState<{ email: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Company | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['companies'], queryFn: () => companyService.list() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['companies'] });

  const save = useMutation({
    mutationFn: async ({ company, values, logo }: { company?: Company; values: FormValues; logo: string | null }) => {
      const body = {
        name: values.name || null,
        email: values.email,
        phone: values.phone || null,
        address: values.address || null,
        tin: values.tin || null,
        currency: values.currency ? values.currency.toUpperCase() : null,
        logo,
      };
      return company ? companyService.update(company.id, body) : companyService.create({ ...body, password: values.password });
    },
    onSuccess: (result, { company }) => {
      toast.success(company ? 'Company updated' : 'Company created');
      refresh();
      setModal(null);
      if (!company) setCreated({ email: result.email });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const setStatus = useMutation({
    mutationFn: (c: Company) => companyService.update(c.id, { status: c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' }),
    onSuccess: (c) => {
      toast.success(c.status === 'ACTIVE' ? 'Company activated' : 'Company suspended - its users can no longer sign in');
      refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const openCompany = (c: Company) => {
    companySelection.set(c.id);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'companies' });
    toast.success(`Now working in ${companyLabel(c)}`);
    navigate('/dashboard');
  };

  const columns: Column<Company>[] = [
    {
      header: 'Company',
      accessor: (c) => (
        <div className="flex items-center gap-3">
          <CompanyLogo company={c} />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{companyLabel(c)}</p>
            <p className="truncate text-xs text-slate-500">{c.email}</p>
          </div>
        </div>
      ),
    },
    { header: 'Phone', accessor: (c) => c.phone || '—', className: 'hidden md:table-cell', headerClassName: 'hidden md:table-cell' },
    { header: 'TIN', accessor: (c) => c.tin || '—', className: 'hidden lg:table-cell', headerClassName: 'hidden lg:table-cell' },
    { header: 'Currency', accessor: (c) => c.currency || '—', className: 'hidden lg:table-cell', headerClassName: 'hidden lg:table-cell' },
    {
      header: 'Users / products',
      accessor: (c) => `${c._count?.users ?? 0} / ${c._count?.products ?? 0}`,
      className: 'hidden sm:table-cell',
      headerClassName: 'hidden sm:table-cell',
    },
    { header: 'Status', accessor: (c) => <Badge tone={c.status === 'ACTIVE' ? 'green' : 'amber'}>{c.status === 'ACTIVE' ? 'Active' : 'Suspended'}</Badge> },
    {
      header: '',
      headerClassName: 'w-44',
      accessor: (c) => (
        <div className="flex justify-end gap-1">
          <button title="Open this company" onClick={() => openCompany(c)} className="rounded-md p-1.5 text-brand-600 hover:bg-brand-50">
            <LogIn className="h-4 w-4" />
          </button>
          <button title="Edit" onClick={() => setModal({ company: c })} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700">
            <Pencil className="h-4 w-4" />
          </button>
          <button
            title={c.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
            onClick={() => setStatus.mutate(c)}
            className="rounded-md p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-700"
          >
            {c.status === 'ACTIVE' ? <PauseCircle className="h-4 w-4" /> : <PlayCircle className="h-4 w-4" />}
          </button>
          <button title="Delete" onClick={() => setDeleteTarget(c)} className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Companies"
        description="Each company works in its own space: its own products, stock, sales, purchases and staff."
        action={
          <Button onClick={() => setModal({})}>
            <Plus className="h-4 w-4" /> New company
          </Button>
        }
      />

      <Card>
        {isLoading ? (
          <TableSkeleton cols={5} />
        ) : isError ? (
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        ) : !data || data.length === 0 ? (
          <EmptyState icon={Building2} title="No companies yet" description="Create a company profile, then give its email and password to the company." />
        ) : (
          <DataTable columns={columns} data={data} rowKey={(c) => c.id} />
        )}
      </Card>

      {modal && (
        <CompanyFormModal
          company={modal.company}
          isSubmitting={save.isPending}
          onClose={() => setModal(null)}
          onSubmit={(values, logo) => save.mutate({ company: modal.company, values, logo })}
        />
      )}

      {created && (
        <Modal
          isOpen
          onClose={() => setCreated(null)}
          title="Company created"
          size="sm"
          footer={<Button onClick={() => setCreated(null)}>Done</Button>}
        >
          <div className="space-y-3 text-sm text-slate-700">
            <p>Give the company these sign-in details:</p>
            <div className="rounded-lg bg-slate-50 p-3">
              <p>
                <span className="text-slate-500">Website:</span> <span className="font-medium">{window.location.origin}</span>
              </p>
              <p>
                <span className="text-slate-500">Email:</span> <span className="font-medium">{created.email}</span>
              </p>
              <p>
                <span className="text-slate-500">Password:</span> the password you just set
              </p>
            </div>
            <p className="text-slate-500">
              They sign in as the company's manager, add their own staff, and can change the password under Profile &amp; settings.
            </p>
          </div>
        </Modal>
      )}

      {deleteTarget && <DeleteCompanyModal company={deleteTarget} onClose={() => setDeleteTarget(null)} onDeleted={refresh} />}
    </div>
  );
}

function CompanyFormModal({
  company,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  company?: Company;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (values: FormValues, logo: string | null) => void;
}) {
  const [logo, setLogo] = useState<string | null>(company?.logo ?? null);
  const [showPassword, setShowPassword] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    // Editing never changes the password, so it is not part of the edit form.
    resolver: zodResolver(company ? baseSchema.extend({ password: z.string().optional() }) : createSchema) as never,
    defaultValues: {
      name: company?.name ?? '',
      email: company?.email ?? '',
      phone: company?.phone ?? '',
      address: company?.address ?? '',
      tin: company?.tin ?? '',
      currency: company?.currency ?? '',
      password: '',
    },
  });

  const onLogo = async (file?: File) => {
    if (!file) return;
    try {
      setLogo(await imageFileToLogo(file));
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={company ? 'Edit company' : 'New company'}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button form="company-form" type="submit" isLoading={isSubmitting}>
            {company ? 'Save changes' : 'Create company'}
          </Button>
        </>
      }
    >
      <form id="company-form" onSubmit={handleSubmit((v) => onSubmit(v, logo))} className="space-y-4">
        <div className="flex items-center gap-4">
          {logo ? (
            <img src={logo} alt="Logo" className="h-16 w-16 rounded-lg border border-slate-200 bg-white object-contain" />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-slate-300 text-slate-400">
              <ImagePlus className="h-6 w-6" />
            </span>
          )}
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              {logo ? 'Change logo' : 'Add logo'}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void onLogo(e.target.files?.[0])} />
            </label>
            {logo && (
              <Button type="button" variant="ghost" onClick={() => setLogo(null)}>
                <X className="h-4 w-4" /> Remove
              </Button>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Company name" placeholder="Optional" error={errors.name?.message} {...register('name')} />
          <Input
            label="Email (required)"
            type="email"
            hint={company ? 'Changing it here does not change the sign-in email.' : 'The company signs in with this email.'}
            error={errors.email?.message}
            {...register('email')}
          />
          <Input label="Phone" placeholder="Optional" error={errors.phone?.message} {...register('phone')} />
          <Input label="TIN number" placeholder="Optional" error={errors.tin?.message} {...register('tin')} />
          <Input label="Currency" placeholder="e.g. RWF (optional)" maxLength={3} error={errors.currency?.message} {...register('currency')} />
          <Input label="Address" placeholder="Optional" error={errors.address?.message} {...register('address')} />
        </div>

        {!company && (
          <div className="relative">
            <Input
              label="Password for the company's sign-in"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              hint="At least 8 characters. Give it to the company together with the email."
              error={errors.password?.message}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-8 rounded p-1 text-slate-400 hover:text-slate-600"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        )}
      </form>
    </Modal>
  );
}

function DeleteCompanyModal({ company, onClose, onDeleted }: { company: Company; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const remove = useMutation({
    mutationFn: () => companyService.remove(company.id, typed),
    onSuccess: () => {
      if (companySelection.get() === company.id) companySelection.set(null);
      toast.success('Company deleted');
      onDeleted();
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
  const matches = typed.trim().toLowerCase() === company.email.toLowerCase();

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Delete company permanently"
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!matches} isLoading={remove.isPending} onClick={() => remove.mutate()}>
            Delete forever
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        <p>
          This permanently deletes <span className="font-semibold">{companyLabel(company)}</span> with <span className="font-semibold">all</span> its
          products, stock, sales, purchases, expenses and users. It cannot be undone.
        </p>
        <p className="text-slate-500">To stop the company temporarily instead, suspend it.</p>
        <Input label={`Type ${company.email} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
    </Modal>
  );
}

