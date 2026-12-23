import { apiClient } from '@/lib/apiClient';
import type { ApiResponse, Company, CompanyStatus } from '@/types';

export interface CompanyInput {
  name?: string | null;
  email: string;
  phone?: string | null;
  address?: string | null;
  tin?: string | null;
  currency?: string | null;
  logo?: string | null;
}

export const companyService = {
  async list(params: { search?: string; status?: CompanyStatus } = {}) {
    const { data } = await apiClient.get<ApiResponse<Company[]>>('/companies', { params });
    return data.data;
  },
  async create(input: CompanyInput & { password: string }) {
    const { data } = await apiClient.post<ApiResponse<Company>>('/companies', input);
    return data.data;
  },
  async update(id: string, input: Partial<CompanyInput> & { status?: CompanyStatus }) {
    const { data } = await apiClient.patch<ApiResponse<Company>>(`/companies/${id}`, input);
    return data.data;
  },
  async remove(id: string, confirmEmail: string) {
    await apiClient.delete(`/companies/${id}`, { data: { confirmEmail } });
  },
};

/** Reads an image file and shrinks it to fit `max` pixels, as a small data: URL for the logo. */
export function imageFileToLogo(file: File, max = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error('Use a PNG, JPEG or WebP image'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not read the image'));
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
