import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray } from 'react-hook-form';
import { formResolver } from '@/lib/zodForm';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { Plus, Pencil, Trash2, Package, Search, ChevronDown } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Can } from '@/components/common/Can';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { Pagination } from '@/components/ui/Pagination';
import { productService, categoryService, unitService, listProductTypes } from '@/services/catalog.service';
import { getErrorMessage } from '@/lib/apiClient';
import { money, qty as formatQty } from '@/lib/format';
import type { Product } from '@/types';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useAuth } from '@/hooks/useAuth';

const PRODUCT_TYPES = [
  { value: 'DIRECT_SALE', label: 'Goods for resale' },
  { value: 'RAW_MATERIAL', label: 'Production material' },
  { value: 'FINISHED_PRODUCT', label: 'Produced item' },
  { value: 'PACKAGING', label: 'Packaging' },
] as const;


const schema = z
  .object({
    name: z.string().min(1, 'Name is required').max(200),
    description: z.string().max(2000).optional(),
    // Optional: left blank, the product goes into the "General" category.
    categoryId: z.string().optional(),
    unitId: z.string().uuid('Select a unit'),
    // Optional: products created before this classification existed stay valid unclassified -
    // but once set, it's what Production's Finished Product / Raw Material dropdowns filter on.
    // Kept as a plain string (not z.enum) so the select's blank "Not classified" option ("")
    // passes validation - translated to undefined at the mutation boundary before it's sent.
    type: z.string().optional(),
    // Optional: none of these have to be decided at creation time - minimumStock/costPrice
    // default to 0 (same as the backend) if left blank, exactly like maximumStock/sellingPrice
    // already do.
    minimumStock: z.coerce.number().min(0, 'Cannot be negative').optional(),
    maximumStock: z.coerce.number().min(0, 'Cannot be negative').optional(),
    costPrice: z.coerce.number().min(0, 'Cannot be negative').optional(),
    sellingPrice: z.coerce.number().min(0, 'Cannot be negative').optional(),
    // Optional and freely toggleable at any time, including when editing an already-perishable
    // product back to not-perishable - never locked or required to be set either way.
    isPerishable: z.boolean(),
    // Required (and positive) only when isPerishable is checked - enforced below via .refine().
    shelfLifeDays: z.coerce.number().int().positive('Shelf life must be a positive number of days').max(3650).optional(),
    // Optional: alternate units a supplier sells this product in, e.g. "Tray" = 30 "Piece".
    // Purchasing/inventory/recipes/production/sales all still operate in `unitId` above only -
    // these just let a Purchase remember and convert what was actually ordered.
    purchaseUnits: z
      .array(
        z.object({
          unitId: z.string().uuid('Select a unit'),
          conversionFactor: z.coerce.number().positive('Must be greater than 0'),
          sellingPrice: z.coerce.number().min(0, 'Cannot be negative').optional(),
        }),
      )
      .optional(),
  })
  .refine((v) => v.maximumStock === undefined || v.maximumStock >= (v.minimumStock ?? 0), {
    message: 'Must be greater than or equal to minimum stock',
    path: ['maximumStock'],
  })
  .refine((v) => !v.isPerishable || v.shelfLifeDays !== undefined, {
    message: 'Shelf life (days) is required for perishable products',
    path: ['shelfLifeDays'],
  })
  .refine((v) => !v.purchaseUnits?.some((u) => u.unitId === v.unitId), {
    message: "A purchase unit can't be the same as the base unit",
    path: ['purchaseUnits'],
  })
  .refine((v) => !v.purchaseUnits || new Set(v.purchaseUnits.map((u) => u.unitId)).size === v.purchaseUnits.length, {
    message: 'Duplicate purchase unit',
    path: ['purchaseUnits'],
  });
type FormValues = z.infer<typeof schema>;

/** The type select holds a built-in type, "custom:<label>" for the company's own, or "" for none. */
const CUSTOM_PREFIX = 'custom:';
function typePayload(value: string | undefined, editing: boolean) {
  if (value?.startsWith(CUSTOM_PREFIX)) return { customType: value.slice(CUSTOM_PREFIX.length) };
  if (value) return { type: value as Product['type'] & string };
  return editing ? { type: null, customType: null } : {};
}

const unitPayload = (units: FormValues['purchaseUnits']) => units?.map((u) => ({ ...u, sellingPrice: u.sellingPrice || null }));

function totalQty(p: Product): number {
  return (p.inventories ?? []).reduce((sum, inv) => sum + Number(inv.quantity), 0);
}

export default function ProductsPage() {
  const queryClient = useQueryClient();
  // Cost is financial/profit information - staff (who need this page read-only to see what's
  // stocked) shouldn't see it, only roles with reporting access.
  const { hasPermission } = useAuth();
  const canSeeCost = hasPermission('reports.read');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 400);
  const [modalState, setModalState] = useState<{ mode: 'create' | 'edit'; product?: Product } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['products', page, debouncedSearch],
    queryFn: () => productService.list({ page, limit: 15, search: debouncedSearch || undefined }),
  });

  const { data: categories } = useQuery({ queryKey: ['categories', 'all'], queryFn: () => categoryService.list({ limit: 100 }) });
  const { data: units } = useQuery({ queryKey: ['units', 'all'], queryFn: () => unitService.list({ limit: 100 }) });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) =>
      productService.create({
        ...values,
        categoryId: values.categoryId || undefined,
        purchaseUnits: unitPayload(values.purchaseUnits),
        type: undefined,
        ...typePayload(values.type, false),
        minimumStock: values.minimumStock ?? 0,
        costPrice: values.costPrice ?? 0,
        shelfLifeDays: values.isPerishable ? values.shelfLifeDays : undefined,
      }),
    onSuccess: () => {
      toast.success('Product created successfully');
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['product-types'] });
      setModalState(null);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: FormValues }) =>
      productService.update(id, {
        ...values,
        categoryId: values.categoryId || undefined,
        purchaseUnits: unitPayload(values.purchaseUnits),
        type: undefined,
        ...typePayload(values.type, true),
        minimumStock: values.minimumStock ?? 0,
        costPrice: values.costPrice ?? 0,
        sellingPrice: values.sellingPrice ?? null,
        shelfLifeDays: values.isPerishable ? values.shelfLifeDays : null,
      }),
    onSuccess: () => {
      toast.success('Product updated successfully');
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['product-types'] });
      setModalState(null);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => productService.remove(id),
    onSuccess: () => {
      toast.success('Product deleted successfully');
      queryClient.invalidateQueries({ queryKey: ['products'] });
      setDeleteTarget(null);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
      setDeleteTarget(null);
    },
  });

  const columns: Column<Product>[] = [
    {
      header: 'Product',
      accessor: (p) => <p className="font-medium text-slate-900">{p.name}</p>,
    },
    { header: 'Category', accessor: (p) => p.category?.name },
    {
      header: 'Type',
      accessor: (p) => p.customType ?? PRODUCT_TYPES.find((t) => t.value === p.type)?.label ?? '—',
      className: 'hidden md:table-cell',
      headerClassName: 'hidden md:table-cell',
    },
    { header: 'Unit', accessor: (p) => p.unit?.abbreviation },
    {
      header: 'Stock',
      accessor: (p) => {
        const qty = totalQty(p);
        const isLow = qty <= Number(p.minimumStock);
        return (
          <Badge tone={isLow ? 'red' : 'green'}>
            {formatQty(qty, p.unit?.abbreviation)}
          </Badge>
        );
      },
    },
    ...(canSeeCost ? [{ header: 'Cost', accessor: (p: Product) => money(p.costPrice) }] : []),
    { header: 'Price', accessor: (p) => (p.sellingPrice ? money(p.sellingPrice) : '—') },
    { header: 'Status', accessor: (p) => <Badge tone={p.isActive ? 'green' : 'slate'}>{p.isActive ? 'Active' : 'Inactive'}</Badge> },
    {
      header: '',
      headerClassName: 'w-24',
      accessor: (p) => (
        <div className="flex justify-end gap-1">
          <Can permission="products.update">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setModalState({ mode: 'edit', product: p });
              }}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              <Pencil className="h-4 w-4" />
            </button>
          </Can>
          <Can permission="products.delete">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(p);
              }}
              className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </Can>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Products"
        description="Everything you buy, sell or keep in stock."
        action={
          <Can permission="products.create">
            <Button onClick={() => setModalState({ mode: 'create' })}>
              <Plus className="h-4 w-4" /> New Product
            </Button>
          </Can>
        }
      />

      <Card>
        <div className="border-b border-slate-100 p-4">
          <div className="relative max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search by name..."
              className="pl-9"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        {isLoading ? (
          <TableSkeleton cols={9} />
        ) : isError ? (
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        ) : !data || data.data.length === 0 ? (
          <EmptyState icon={Package} title="No products found" description="Try a different search or add a new product." />
        ) : (
          <>
            <DataTable columns={columns} data={data.data} rowKey={(p) => p.id} />
            <Pagination meta={data.meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      {modalState && (
        <ProductFormModal
          product={modalState.product}
          categories={categories?.data ?? []}
          units={units?.data ?? []}
          isSubmitting={createMutation.isPending || updateMutation.isPending}
          onClose={() => setModalState(null)}
          onSubmit={(values) =>
            modalState.mode === 'edit' && modalState.product
              ? updateMutation.mutate({ id: modalState.product.id, values })
              : createMutation.mutate(values)
          }
        />
      )}

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Delete product"
        message={`Are you sure you want to delete "${deleteTarget?.name}"?`}
        confirmLabel="Delete"
        isLoading={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </div>
  );
}

const NEW_OPTION_VALUE = '__new__';

function ProductFormModal({
  product,
  categories,
  units,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  product?: Product;
  categories: { id: string; name: string }[];
  units: { id: string; name: string; abbreviation: string }[];
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (values: FormValues) => void;
}) {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: formResolver(schema),
    defaultValues: {
      name: product?.name ?? '',
      description: product?.description ?? '',
      categoryId: product?.categoryId ?? '',
      unitId: product?.unitId ?? '',
      type: product?.customType ? `${CUSTOM_PREFIX}${product.customType}` : (product?.type ?? ''),
      minimumStock: product?.minimumStock ? Number(product.minimumStock) : undefined,
      maximumStock: product?.maximumStock ? Number(product.maximumStock) : undefined,
      costPrice: product?.costPrice ? Number(product.costPrice) : undefined,
      sellingPrice: product?.sellingPrice ? Number(product.sellingPrice) : undefined,
      isPerishable: product?.isPerishable ?? false,
      shelfLifeDays: product?.shelfLifeDays ?? undefined,
      purchaseUnits:
        product?.purchaseUnits?.map((pu) => ({
          unitId: pu.unitId,
          conversionFactor: Number(pu.conversionFactor),
          sellingPrice: pu.sellingPrice ? Number(pu.sellingPrice) : undefined,
        })) ?? [],
    },
  });
  const { fields: purchaseUnitFields, append: appendPurchaseUnit, remove: removePurchaseUnit } = useFieldArray({ control, name: 'purchaseUnits' });

  const isPerishable = watch('isPerishable');

  // New products start in "Piece" so only the name is needed.
  useEffect(() => {
    if (product || watch('unitId')) return;
    const piece = units.find((u) => u.abbreviation === 'PC') ?? units[0];
    if (piece) setValue('unitId', piece.id);
  }, [product, units, setValue, watch]);

  const { data: customTypes } = useQuery({ queryKey: ['product-types'], queryFn: listProductTypes });
  const [addedTypes, setAddedTypes] = useState<string[]>([]);
  const [addingType, setAddingType] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const typeOptions = [...new Set([...(customTypes ?? []), ...addedTypes, ...(product?.customType ? [product.customType] : [])])].sort();
  const addNewType = () => {
    const name = newTypeName.trim();
    if (!name) return;
    setAddedTypes((all) => [...all, name]);
    setValue('type', `${CUSTOM_PREFIX}${name}`, { shouldValidate: true });
    setAddingType(false);
    setNewTypeName('');
  };

  // Rarely needed fields stay folded away unless this product already uses them.
  const [showMore, setShowMore] = useState(
    !!product && (!!product.description || Number(product.minimumStock) > 0 || !!product.maximumStock || product.isPerishable || (product.purchaseUnits?.length ?? 0) > 0),
  );
  const baseUnitId = watch('unitId');
  const baseUnit = units.find((u) => u.id === baseUnitId);

  // Inline "+ Add Category" / "+ Add Unit" - create the reference entity without leaving this
  // form, then auto-select it. Reuses the existing Category/Unit models and their existing
  // uniqueness constraints (the API rejects a duplicate name the same way the Categories/Units
  // pages already do).
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [addingUnit, setAddingUnit] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitAbbreviation, setNewUnitAbbreviation] = useState('');

  const createCategoryMutation = useMutation({
    mutationFn: (name: string) => categoryService.create({ name }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['categories', 'all'] });
      setValue('categoryId', created.id, { shouldValidate: true });
      setAddingCategory(false);
      setNewCategoryName('');
      toast.success(`Category "${created.name}" created`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const createUnitMutation = useMutation({
    mutationFn: (input: { name: string; abbreviation: string }) => unitService.create(input),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['units', 'all'] });
      setValue('unitId', created.id, { shouldValidate: true });
      setAddingUnit(false);
      setNewUnitName('');
      setNewUnitAbbreviation('');
      toast.success(`Unit "${created.name}" created`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={product ? 'Edit product' : 'New product'}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button form="product-form" type="submit" isLoading={isSubmitting}>
            {product ? 'Save changes' : 'Create product'}
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input label="Name" error={errors.name?.message} {...register('name')} />
        <div>
          <Select
            label="Product type (optional)"
            hint="Pick one, or add your own type."
            error={errors.type?.message}
            {...register('type')}
            onChange={(e) => {
              if (e.target.value === NEW_OPTION_VALUE) {
                setAddingType(true);
                return;
              }
              register('type').onChange(e);
            }}
          >
            <option value="">Not classified</option>
            {PRODUCT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
            {typeOptions.map((t) => (
              <option key={t} value={`${CUSTOM_PREFIX}${t}`}>
                {t}
              </option>
            ))}
            <option value={NEW_OPTION_VALUE}>+ Add a type</option>
          </Select>
          {addingType && (
            <div className="mt-2 flex items-end gap-2 rounded-lg border border-slate-200 p-2">
              <Input
                className="flex-1"
                label="New type"
                placeholder="e.g. Spare parts"
                maxLength={60}
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addNewType();
                  }
                }}
              />
              <Button type="button" size="sm" disabled={!newTypeName.trim()} onClick={addNewType}>
                Add
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setAddingType(false)}>
                Cancel
              </Button>
            </div>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Select
              label="Category"
              error={errors.categoryId?.message}
              {...register('categoryId')}
              onChange={(e) => {
                if (e.target.value === NEW_OPTION_VALUE) {
                  setAddingCategory(true);
                  return;
                }
                register('categoryId').onChange(e);
              }}
            >
              <option value="">General (default)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={NEW_OPTION_VALUE}>+ Add Category</option>
            </Select>
            {addingCategory && (
              <div className="mt-2 flex items-end gap-2 rounded-lg border border-slate-200 p-2">
                <Input
                  className="flex-1"
                  label="New category name"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  isLoading={createCategoryMutation.isPending}
                  disabled={!newCategoryName.trim()}
                  onClick={() => createCategoryMutation.mutate(newCategoryName.trim())}
                >
                  Add
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setAddingCategory(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
          <div>
            <Select
              label="Base unit (stock is counted in this)"
              error={errors.unitId?.message}
              {...register('unitId')}
              onChange={(e) => {
                if (e.target.value === NEW_OPTION_VALUE) {
                  setAddingUnit(true);
                  return;
                }
                register('unitId').onChange(e);
              }}
            >
              <option value="">Select unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.abbreviation})
                </option>
              ))}
              <option value={NEW_OPTION_VALUE}>+ Add Unit</option>
            </Select>
            {addingUnit && (
              <div className="mt-2 flex items-end gap-2 rounded-lg border border-slate-200 p-2">
                <Input className="flex-1" label="Name" placeholder="Kilogram" value={newUnitName} onChange={(e) => setNewUnitName(e.target.value)} />
                <Input
                  className="w-20"
                  label="Abbr."
                  placeholder="KG"
                  value={newUnitAbbreviation}
                  onChange={(e) => setNewUnitAbbreviation(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  isLoading={createUnitMutation.isPending}
                  disabled={!newUnitName.trim() || !newUnitAbbreviation.trim()}
                  onClick={() => createUnitMutation.mutate({ name: newUnitName.trim(), abbreviation: newUnitAbbreviation.trim() })}
                >
                  Add
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setAddingUnit(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Cost price (optional)"
            type="number"
            step="0.01"
            placeholder="0"
            hint="Defaults to 0 if left blank."
            error={errors.costPrice?.message}
            {...register('costPrice')}
          />
          <Input
            label="Selling price (optional)"
            type="number"
            step="0.01"
            hint="Price of one base unit."
            error={errors.sellingPrice?.message}
            {...register('sellingPrice')}
          />
        </div>
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          More options (description, stock limits, expiry, other units)
          <ChevronDown className={`h-4 w-4 transition-transform ${showMore ? 'rotate-180' : ''}`} />
        </button>
        <div className={showMore ? 'space-y-4' : 'hidden'}>
        <Textarea label="Description" rows={2} error={errors.description?.message} {...register('description')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Minimum stock (optional)"
            type="number"
            step="0.01"
            placeholder="0"
            hint="Defaults to 0 if left blank."
            error={errors.minimumStock?.message}
            {...register('minimumStock')}
          />
          <Input
            label="Maximum stock (optional)"
            type="number"
            step="0.01"
            error={errors.maximumStock?.message}
            {...register('maximumStock')}
          />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <input id="isPerishable" type="checkbox" className="h-4 w-4 rounded border-slate-300" {...register('isPerishable')} />
            <label htmlFor="isPerishable" className="text-sm text-slate-700">
              This product is perishable
            </label>
          </div>
          <p className="mt-1 text-xs text-slate-500">Optional - leave unchecked if it doesn't expire. Can be switched either way anytime, including when editing later.</p>
        </div>
        {isPerishable && (
          <Input
            label="Shelf life (days)"
            type="number"
            min={1}
            step={1}
            hint="Expiry date is calculated automatically as Received Date + Shelf Life each time stock comes in."
            error={errors.shelfLifeDays?.message}
            {...register('shelfLifeDays')}
          />
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-700">Other units (optional)</p>
              <p className="text-xs text-slate-500">
                Box, roll, bundle… that you buy or sell this in. Say how many {baseUnit?.abbreviation ?? 'base units'} one holds; stock is
                always counted in {baseUnit?.abbreviation ?? 'the base unit'}.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => appendPurchaseUnit({ unitId: '', conversionFactor: 1 })}
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </div>
          {errors.purchaseUnits?.message && <p className="mb-2 text-xs text-red-600">{errors.purchaseUnits.message}</p>}
          {purchaseUnitFields.length > 0 && (
            <div className="space-y-2">
              {purchaseUnitFields.map((field, index) => (
                <div key={field.id} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[1.3fr_1fr_1fr_auto]">
                  <Select label={index === 0 ? 'Unit' : undefined} {...register(`purchaseUnits.${index}.unitId` as const)}>
                    <option value="">Select unit</option>
                    {units
                      .filter((u) => u.id !== baseUnitId)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.abbreviation})
                        </option>
                      ))}
                  </Select>
                  <Input
                    label={index === 0 ? `Holds (${baseUnit?.abbreviation ?? 'base'})` : undefined}
                    type="number"
                    step="0.0001"
                    min={0}
                    {...register(`purchaseUnits.${index}.conversionFactor` as const)}
                  />
                  <div className="order-last col-span-3 sm:order-none sm:col-span-1">
                    <Input
                      label={index === 0 ? 'Selling price' : undefined}
                      type="number"
                      step="0.01"
                      min={0}
                      placeholder="Auto"
                      {...register(`purchaseUnits.${index}.sellingPrice` as const)}
                    />
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => removePurchaseUnit(index)}>
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
        </div>
      </form>
    </Modal>
  );
}
