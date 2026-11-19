import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { Field } from "./Field";
import { Network, Loader2 } from "lucide-react";
import type {
  LocalBusinessProfile,
  LocalListingConnection,
} from "@/types/schemas/local-seo";
import { IntegrationConnectionCard } from "@/client/features/integrations/IntegrationConnectionCard";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { saveLocalListingConnection } from "@/serverFunctions/local-seo";

export function ListingsConnection({
  projectId,
  profile,
  connection,
  canManage,
}: {
  projectId: string;
  profile: LocalBusinessProfile;
  connection: LocalListingConnection | null;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [ghlLocationId, setGhlLocationId] = useState(
    connection?.ghlLocationId ?? "",
  );
  const [managementUrl, setManagementUrl] = useState(
    connection?.managementUrl ?? "",
  );
  const [engine, setEngine] = useState<"yext" | "uberall" | "unknown">(
    connection?.engine ?? "yext",
  );
  const [status, setStatus] = useState<
    | "setup_required"
    | "provisioning"
    | "active"
    | "attention_required"
    | "canceled"
    | "unavailable"
  >(
    connection?.status === "not_connected"
      ? "setup_required"
      : (connection?.status ?? "setup_required"),
  );
  const save = useMutation({
    mutationFn: () =>
      saveLocalListingConnection({
        data: {
          projectId,
          profileId: profile.id,
          ghlLocationId,
          engine,
          status,
          managementUrl,
          lastError: null,
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["local-seo", "listing", projectId],
      });
      toast.success("GoHighLevel Listings connection saved");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  return (
    <IntegrationConnectionCard
      title="GoHighLevel Listings"
      icon={<Network className="size-4" />}
      status={
        connection?.status === "active"
          ? "connected"
          : connection
            ? "setup_required"
            : "disconnected"
      }
    >
      <p className="mb-4 text-sm text-base-content/70">
        GoHighLevel and its listings provider handle syndication. OpenSEO stores
        the account link and audits the published evidence.
      </p>
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <fieldset className="contents" disabled={!canManage}>
          <Field
            label="GHL location ID"
            value={ghlLocationId}
            onChange={setGhlLocationId}
          />
          <Field
            label="Listings management URL"
            type="url"
            value={managementUrl}
            onChange={setManagementUrl}
          />
          <label className="form-control">
            <span className="label-text mb-1 text-sm font-medium">
              Syndication engine
            </span>
            <select
              className="select select-bordered"
              value={engine}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === "yext" ||
                  value === "uberall" ||
                  value === "unknown"
                ) {
                  setEngine(value);
                }
              }}
            >
              <option value="yext">Yext</option>
              <option value="uberall">Uberall</option>
              <option value="unknown">Unknown</option>
            </select>
          </label>
          <label className="form-control">
            <span className="label-text mb-1 text-sm font-medium">
              Stored status
            </span>
            <select
              className="select select-bordered"
              value={status}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === "setup_required" ||
                  value === "provisioning" ||
                  value === "active" ||
                  value === "attention_required" ||
                  value === "canceled" ||
                  value === "unavailable"
                ) {
                  setStatus(value);
                }
              }}
            >
              <option value="setup_required">Setup required</option>
              <option value="provisioning">Provisioning</option>
              <option value="active">Active</option>
              <option value="attention_required">Attention required</option>
              <option value="canceled">Canceled</option>
              <option value="unavailable">Unavailable</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <button
              className="btn btn-primary"
              type="submit"
              disabled={save.isPending}
            >
              {save.isPending && <Loader2 className="size-4 animate-spin" />}
              Save connection
            </button>
            {connection?.managementUrl && (
              <SafeExternalLink
                className="btn btn-outline"
                url={connection.managementUrl}
                label="Open in GoHighLevel"
              />
            )}
          </div>
        </fieldset>
      </form>
      <p className="mt-4 text-xs text-base-content/50">
        Status is stored evidence. OpenSEO does not claim a live GHL or Yext
        status check.
      </p>
    </IntegrationConnectionCard>
  );
}
