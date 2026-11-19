import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { Field } from "./Field";
import type { FormEvent } from "react";
import { Building2, Loader2 } from "lucide-react";
import type { LocalBusinessProfile } from "@/types/schemas/local-seo";
import { saveLocalBusinessProfile } from "@/serverFunctions/local-seo";

export function BusinessProfileEditor({
  projectId,
  profile,
  canManage,
}: {
  projectId: string;
  profile: LocalBusinessProfile | null;
  canManage: boolean;
}) {
  const [editing, setEditing] = useState(!profile);
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => ({
    name: profile?.name ?? "",
    addressLine1: profile?.addressLine1 ?? "",
    addressLine2: profile?.addressLine2 ?? "",
    locality: profile?.locality ?? "",
    region: profile?.region ?? "",
    postalCode: profile?.postalCode ?? "",
    countryCode: profile?.countryCode ?? "US",
    phone: profile?.phone ?? "",
    websiteUrl: profile?.websiteUrl ?? "",
    latitude: profile ? String(profile.latitude) : "",
    longitude: profile ? String(profile.longitude) : "",
    googlePlaceId: profile?.googlePlaceId ?? "",
    googleCid: profile?.googleCid ?? "",
  }));
  const set = (name: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [name]: value }));
  const save = useMutation({
    mutationFn: () =>
      saveLocalBusinessProfile({
        data: {
          projectId,
          profileId: profile?.id,
          name: form.name,
          addressLine1: form.addressLine1,
          addressLine2: form.addressLine2.trim() || null,
          locality: form.locality,
          region: form.region,
          postalCode: form.postalCode,
          countryCode: form.countryCode,
          phone: form.phone,
          websiteUrl: form.websiteUrl,
          latitude: Number(form.latitude),
          longitude: Number(form.longitude),
          googlePlaceId: form.googlePlaceId.trim() || null,
          googleCid: form.googleCid.trim() || null,
          isPrimary: true,
          verifiedAt: profile?.verifiedAt ?? null,
        },
      }),
    onSuccess: async () => {
      await Promise.all(
        ["profiles", "listing"].map((key) =>
          queryClient.invalidateQueries({
            queryKey: ["local-seo", key, projectId],
          }),
        ),
      );
      setEditing(false);
      toast.success("Business profile saved");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (
      !Number.isFinite(Number(form.latitude)) ||
      !Number.isFinite(Number(form.longitude))
    ) {
      toast.error("Enter valid latitude and longitude values");
      return;
    }
    save.mutate();
  };

  return (
    <section className="rounded-xl border border-base-300 bg-base-100 p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
          <Building2 className="size-5" />
        </span>
        <div>
          <h2 className="font-semibold">
            1. Business profile · {profile ? "Saved" : "Setup required"}
          </h2>
          <p className="text-sm text-base-content/60">
            Save the details customers should see when they find your business
            on Google Maps.
          </p>
        </div>
      </div>
      {profile && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-base-200 p-4">
          <div>
            <h3 className="font-semibold">{profile.name}</h3>
            <p className="text-sm">
              {[
                profile.addressLine1,
                profile.addressLine2,
                profile.locality,
                profile.region,
                profile.postalCode,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
          </div>
          <button
            className="btn btn-outline btn-sm"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            {editing
              ? "Hide details"
              : canManage
                ? "Edit profile"
                : "View details"}
          </button>
        </div>
      )}
      {(editing || !profile) && (
        <form className="grid gap-4 md:grid-cols-2" onSubmit={submit}>
          <fieldset className="contents" disabled={!canManage}>
            <Field
              label="Business name"
              value={form.name}
              onChange={(value) => set("name", value)}
            />
            <Field
              label="Phone"
              type="tel"
              value={form.phone}
              onChange={(value) => set("phone", value)}
            />
            <Field
              label="Address"
              value={form.addressLine1}
              onChange={(value) => set("addressLine1", value)}
            />
            <Field
              label="Suite or unit"
              required={false}
              value={form.addressLine2}
              onChange={(value) => set("addressLine2", value)}
            />
            <Field
              label="City"
              value={form.locality}
              onChange={(value) => set("locality", value)}
            />
            <Field
              label="State or region"
              value={form.region}
              onChange={(value) => set("region", value)}
            />
            <Field
              label="Postal code"
              value={form.postalCode}
              onChange={(value) => set("postalCode", value)}
            />
            <Field
              label="Country code"
              value={form.countryCode}
              onChange={(value) => set("countryCode", value.toUpperCase())}
            />
            <Field
              label="Website"
              type="url"
              value={form.websiteUrl}
              onChange={(value) => set("websiteUrl", value)}
              placeholder="https://example.com"
            />
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="Latitude"
                type="number"
                value={form.latitude}
                onChange={(value) => set("latitude", value)}
              />
              <Field
                label="Longitude"
                type="number"
                value={form.longitude}
                onChange={(value) => set("longitude", value)}
              />
            </div>
            <Field
              label="Google Place ID"
              required={false}
              value={form.googlePlaceId}
              onChange={(value) => set("googlePlaceId", value)}
            />
            <Field
              label="Google CID"
              required={false}
              value={form.googleCid}
              onChange={(value) => set("googleCid", value)}
            />
            <div className="md:col-span-2">
              <button
                className="btn btn-primary"
                type="submit"
                disabled={save.isPending}
              >
                {save.isPending && <Loader2 className="size-4 animate-spin" />}
                {profile ? "Update profile" : "Save profile"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
