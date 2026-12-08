import { forwardRef, useId, type ReactNode, type SelectHTMLAttributes } from "react";

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { id, label, hint, error, className = "", children, "aria-describedby": describedBy, ...rest },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const hintId = `${selectId}-hint`;
  const errorId = `${selectId}-error`;
  const desc = [describedBy, hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined;

  return (
    <div className="ds-field">
      {label ? (
        <label htmlFor={selectId} className="ds-label">
          {label}
        </label>
      ) : null}
      <select
        ref={ref}
        id={selectId}
        className={`ds-select ${className}`.trim()}
        aria-invalid={Boolean(error) || rest["aria-invalid"]}
        aria-describedby={desc}
        {...rest}
      >
        {children}
      </select>
      {hint ? (
        <p id={hintId} className="ds-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="ds-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
});
