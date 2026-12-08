import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  leadingIcon?: ReactNode;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { id, label, hint, error, leadingIcon, className = "", "aria-describedby": describedBy, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const desc = [describedBy, hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined;

  return (
    <div className="ds-field">
      {label ? (
        <label htmlFor={inputId} className="ds-label">
          {label}
        </label>
      ) : null}
      <div className="ds-input-wrap" data-has-icon={Boolean(leadingIcon) || undefined}>
        {leadingIcon ? <span className="ds-input-icon">{leadingIcon}</span> : null}
        <input
          ref={ref}
          id={inputId}
          className={`ds-input ${className}`.trim()}
          aria-invalid={Boolean(error) || rest["aria-invalid"]}
          aria-describedby={desc}
          {...rest}
        />
      </div>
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
