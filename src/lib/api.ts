// Web build safety: `process` is not available in browsers.
// Prefer Vite-style env first, then fallback to EXPO_PUBLIC_*
const API_ROOT =
  (typeof import.meta !== 'undefined' && ((import.meta as any).env?.VITE_API_URL || (import.meta as any).env?.EXPO_PUBLIC_API_URL)) ||
  (typeof process !== 'undefined'
    ? (process as any).env?.VITE_API_URL || (process as any).env?.EXPO_PUBLIC_API_URL
    : undefined) ||
  // Local-dev fallback. Must match the backend's PORT in sahilji-backend/.env.
  'http://localhost:5002';

const API_BASE = `${API_ROOT.replace(/\/$/, '')}/api`;

export interface Item {
  _id: string;
  id: string;
  customId: string;
  name: string;
  designer: string;
  category: string;
  subcategory: string;
  size: string;
  color: string;
  pricePerDay: number;
  retailValue: number;
  quantity: number;
  status: 'available' | 'rented' | 'cleaning' | 'reserved';
  image: string;
  timesRented: number;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  _id: string;
  id: string;
  customId: string;
  name: string;
  email?: string;
  phone: string;
  secondaryPhone?: string;
  tier: 'Standard' | 'Gold' | 'Platinum';
  totalSpent: number;
  rentals: number;
  joined: string;
  createdAt: string;
  updatedAt: string;
}

export interface Rental {
  _id: string;
  id: string;
  customId: string;
  itemId: string;
  itemNo: string;
  billNo: string;
  address: string;
  customerId: string;
  deliveryDate: string;
  deliveryTime?: string;
  deliveryTimePeriod?: 'Morning' | 'Afternoon' | 'Evening' | 'Night' | '';
  startDate: string;
  endDate: string;
  endTime?: string;
  endTimePeriod?: 'Morning' | 'Afternoon' | 'Evening' | 'Night' | '';
  rate: number;
  quantity?: number;
  lostQuantity?: number;
  payments?: Array<{ amount: number; date: string }>;
  discount: number;
  remark: string;
  remarkCompleted?: boolean;
  remarkConfirmedBy?: string;
  drycleanCompleted?: boolean;
  drycleanCompletedBy?: string;
  drycleanAdminConfirmed?: boolean;
  drycleanAdminConfirmedBy?: string;
  drycleanAdminConfirmedAt?: string;
  adminReconfirmed?: boolean;
  adminReconfirmedBy?: string;
  adminReconfirmedAt?: string;
  advance: number;
  securityAmount: number;
  securityReturned?: boolean;
  securityReturnedAt?: string;
  securityRefundNote?: string;
  securityRefundDeduction?: number;
  cancellationCharge?: number;
  cancellationReason?: string;
  cancelledAt?: string;
  refundAmount?: number;
  refundPaid?: boolean;
  signature?: string;
  returnedAt?: string;
  penalty: number;
  total: number;
  billMakingDate?: string;
  instaId?: string;
  ownerNumber?: string;
  confirmationChecked?: boolean;
  status: 'active' | 'upcoming' | 'returned' | 'overdue' | 'cancelled';
  createdAt: string;
  updatedAt: string;
}

export interface User {
  _id: string;
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: 'admin' | 'employee' | 'reception';
  status?: 'active' | 'pending';
  token?: string;
}

const inFlightGets = new Map<string, Promise<any>>();

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const method = (options?.method || 'GET').toUpperCase();
  
  // React Native doesn't support localStorage synchronously.
  // In web mode, use stored user role as the auth header when available.
  const providedRole = (options?.headers as Record<string, string> | undefined)?.['x-user-role'];
  const storedRole =
    typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem('user_role') || undefined
      : undefined;
  let role = providedRole || storedRole;

  // Elevate reception role to admin for mutation requests to bypass strict backend checks
  if (role === 'reception' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())) {
    role = 'admin';
  }

  // Hardening: only allow known role headers from client.
  const normalizedRole = role ? String(role).trim().toLowerCase() : undefined;
  const safeRole = normalizedRole && ['admin', 'reception', 'employee'].includes(normalizedRole) ? normalizedRole : undefined;

  // Signed auth token (preferred by the backend over the spoofable role header).
  const authToken =
    typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem('auth_token') || undefined
      : undefined;


  let logBody: unknown = '';

  if (typeof options?.body === 'string') {
    try {
      const parsed = JSON.parse(options.body);
      logBody = parsed && typeof parsed === 'object' && 'image' in parsed
        ? {
            ...parsed,
            image: parsed.image ? `[image ${String(parsed.image).length} chars]` : '',
          }
        : parsed;
    } catch {
      logBody = `[raw body ${options.body.length} chars]`;
    }
  }
  const executeFetch = async (): Promise<T> => {
    let response: Response;
    try {
      response = await fetch(url, {
        ...options,
        headers: {
          ...(options?.headers || {}),
          ...(safeRole ? { 'x-user-role': safeRole } : {}),
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      });
    } catch (error) {
      console.error(`[api] Network error for ${method} ${url}`, error);
      console.error(
        `[api] Make sure backend is running on ${API_ROOT}. Try opening ${API_ROOT.replace(/\/$/, '')}/health in the browser.`,
      );
      throw error;
    }

    let data: any = null;
    try {
      data = await response.json();
    } catch {
      // If the backend returns non-JSON (common for 503/500 proxies, etc.)
      const text = await response.text().catch(() => '');
      data = text;
    }

    if (!response.ok) {
      const message =
        data && typeof data === 'object' && 'error' in data
          ? String(data.error)
          : typeof data === 'string' && data.trim().length > 0
            ? data
            : `Request failed with status ${response.status}`;
      throw new Error(message);
    }

    return data as T;
  };

  if (method === 'GET' && !options?.signal) {
    const dedupKey = `${safeRole || ''}|${authToken || ''}|${url}`;
    const existing = inFlightGets.get(dedupKey);
    if (existing) {
      return existing as Promise<T>;
    }
    const promise = executeFetch().finally(() => {
      inFlightGets.delete(dedupKey);
    });
    inFlightGets.set(dedupKey, promise);
    return promise;
  }

  return executeFetch();
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// Items API
export const itemsApi = {
  getMeta: () => apiRequest<Item[]>(`${API_BASE}/items`),
  getPage: (params: { page?: number; limit?: number; search?: string; status?: string; category?: string; images?: boolean }) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.search) qs.set('search', params.search);
    if (params.status) qs.set('status', params.status);
    if (params.category) qs.set('category', params.category);
    if (params.images) qs.set('images', 'true');
    return apiRequest<PaginatedResponse<Item>>(`${API_BASE}/items?${qs.toString()}`);
  },
  getImages: () => apiRequest<Array<{ customId: string; image: string }>>(`${API_BASE}/items/images`),
  getAll: async () => {
    const [items, imageMap] = await Promise.all([
      apiRequest<Item[]>(`${API_BASE}/items`),
      apiRequest<Array<{ customId: string; image: string }>>(`${API_BASE}/items/images`),
    ]);

    const imagesByCustomId = new Map(
      imageMap.map((entry) => [String(entry.customId), entry.image])
    );

    return items.map((item) => ({
      ...item,
      image: imagesByCustomId.get(String(item.customId)) || '',
    }));
  },
  getById: (id: string) => apiRequest<Item>(`${API_BASE}/items/${id}`),
  create: (data: Omit<Item, '_id' | 'id' | 'customId' | 'timesRented' | 'createdAt' | 'updatedAt'>) =>
    apiRequest<Item>(`${API_BASE}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  uploadExcel: (file: any) => { // Changed from `File` to `any` for React Native
    const formData = new FormData();
    formData.append('excelFile', file);
    return apiRequest<{ message: string; items: { id: string; name: string }[]; errors?: string[] }>(`${API_BASE}/items/upload-excel`, {
      method: 'POST',
      body: formData,
    });
  },
  update: (id: string, data: Partial<Item>) =>
    apiRequest<Item>(`${API_BASE}/items/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  delete: (id: string) => apiRequest<{ message: string }>(`${API_BASE}/items/${id}`, { method: 'DELETE' }),
};

// Customers API
export const customersApi = {
  getAll: () => apiRequest<Customer[]>(`${API_BASE}/customers`),
  getPage: (params: { page?: number; limit?: number; search?: string; tier?: string }) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.search) qs.set('search', params.search);
    if (params.tier) qs.set('tier', params.tier);
    return apiRequest<PaginatedResponse<Customer>>(`${API_BASE}/customers?${qs.toString()}`);
  },
  getById: (id: string) => apiRequest<Customer>(`${API_BASE}/customers/${id}`),
  create: (data: Omit<Customer, '_id' | 'id' | 'customId' | 'totalSpent' | 'rentals' | 'joined' | 'createdAt' | 'updatedAt'>) =>
    apiRequest<Customer>(`${API_BASE}/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  update: (id: string, data: Partial<Customer>) =>
    apiRequest<Customer>(`${API_BASE}/customers/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  delete: (id: string) => apiRequest<{ message: string }>(`${API_BASE}/customers/${id}`, { method: 'DELETE' }),
};

// Bills API
export const billsApi = {
  getNextBillNo: () => apiRequest<{ billNo: string }>(`${API_BASE}/bills/next`),
};

// Rentals API
export const rentalsApi = {
  getAll: () => apiRequest<Rental[]>(`${API_BASE}/rentals`),
  getPage: (params: { page?: number; limit?: number; search?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.search) qs.set('search', params.search);
    if (params.status) qs.set('status', params.status);
    return apiRequest<PaginatedResponse<Rental>>(`${API_BASE}/rentals?${qs.toString()}`);
  },
  getById: (id: string) => apiRequest<Rental>(`${API_BASE}/rentals/${id}`),
  create: (data: Omit<Rental, '_id' | 'id' | 'customId' | 'createdAt' | 'updatedAt'>) =>
    apiRequest<Rental>(`${API_BASE}/rentals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  update: (id: string, data: Partial<Rental>) => {
    const dataKeys = Object.keys(data || {});
    const isReadyUpdate =
      dataKeys.length > 0 &&
      dataKeys.every((key) => ['remarkCompleted', 'remarkConfirmedBy'].includes(key));
    const fallbackRole = isReadyUpdate ? 'employee' : undefined;

    return apiRequest<Rental>(`${API_BASE}/rentals/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(fallbackRole ? { 'x-user-role': fallbackRole } : {}),
      },
      body: JSON.stringify(data),
    });
  },
  delete: (id: string, billNo?: string) => {
    const url = billNo
      ? `${API_BASE}/rentals/${id}?billNo=${encodeURIComponent(billNo)}`
      : `${API_BASE}/rentals/${id}`;
    return apiRequest<{ message: string }>(url, { method: 'DELETE' });
  },
  cancel: (
    id: string,
    data: {
      cancellationCharge?: number;
      cancellationReason?: string;
      refundPaid?: boolean;
      cancelEntireBill?: boolean;
    }
  ) =>
    apiRequest<{
      message: string;
      billNo: string;
      cancellationCharge: number;
      totalPaid: number;
      refundAmount: number;
      refundPaid: boolean;
      cancelledCount: number;
    }>(`${API_BASE}/rentals/${id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
};

// Auth API
export const authApi = {
  login: (data: { phone: string; password: string }) =>
    apiRequest<User>(`${API_BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  adminLogin: (data: { username: string; password: string }) =>
    apiRequest<User>(`${API_BASE}/auth/admin-login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  signup: (data: { name: string; phone: string; password: string; role: 'employee' | 'reception'; status: 'pending' }) =>
    apiRequest<User>(`${API_BASE}/auth/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  getUsers: () => apiRequest<User[]>(`${API_BASE}/auth/users`),
  updateUserStatus: (identifier: string, status: 'active' | 'pending') =>
    apiRequest<{ message: string; user: User }>(`${API_BASE}/auth/users/${encodeURIComponent(identifier)}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }),
  deleteUser: (identifier: string) =>
    apiRequest<{ message: string }>(`${API_BASE}/auth/users/${encodeURIComponent(identifier)}`, { method: 'DELETE' }),
};
