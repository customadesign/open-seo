export function Field({
  label,
  value,
  onChange,
  type = "text",
  required = true,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "url" | "tel" | "number";
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="form-control">
      <span className="label-text mb-1 text-sm font-medium">{label}</span>
      <input
        className="input input-bordered w-full"
        step={type === "number" ? "any" : undefined}
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
