'use client';

import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { ApiError, apiRequest, SafeUser } from '@/lib/api';

export default function ProfilePage() {
  const router = useRouter();
  const { user, accessToken, isLoading, setUser } = useAuth();
  const [firstName, setFirstName] = useState<string | null>(null);
  const [lastName, setLastName] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [isLoading, user, router]);

  const effectiveFirstName = firstName ?? user?.firstName ?? '';
  const effectiveLastName = lastName ?? user?.lastName ?? '';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    setSaving(true);

    try {
      const updated = await apiRequest<SafeUser>('/users/me', {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify({
          firstName: effectiveFirstName,
          lastName: effectiveLastName,
        }),
      });
      setUser(updated);
      setStatusMsg('Profile updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  if (isLoading || !user) {
    return (
      <div className="mx-auto mt-16 max-w-md text-center text-sm text-zinc-500">
        Loading profile...
      </div>
    );
  }

  return (
    <div className="mx-auto mt-12 max-w-md rounded-lg border border-zinc-200 bg-white p-6 shadow-sm">
      <h1 className="text-2xl font-semibold">Your Profile</h1>
      <p className="mt-1 text-sm text-zinc-600">{user.email}</p>
      <div className="mt-3 flex gap-2 text-xs">
        <span className="rounded bg-zinc-100 px-2 py-1 font-medium text-zinc-700">
          Role: {user.role}
        </span>
        <span
          className={`rounded px-2 py-1 font-medium ${
            user.isEmailVerified
              ? 'bg-emerald-50 text-emerald-700'
              : 'bg-amber-50 text-amber-700'
          }`}
        >
          {user.isEmailVerified ? 'Email verified' : 'Email not verified'}
        </span>
      </div>

      {statusMsg && (
        <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="mt-6 space-y-4">
        <div>
          <label className="block text-sm font-medium text-zinc-700">
            First name
          </label>
          <input
            type="text"
            required
            value={effectiveFirstName}
            onChange={(e) => setFirstName(e.target.value)}
            className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-zinc-700">
            Last name
          </label>
          <input
            type="text"
            required
            value={effectiveLastName}
            onChange={(e) => setLastName(e.target.value)}
            className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save changes'}
        </button>
      </form>
    </div>
  );
}
