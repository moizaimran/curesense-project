import { useId } from "react";

// Labelled text input for the auth pages. The label is linked to the input
// (htmlFor/id), so clicking the label focuses the field and screen readers
// announce the field by its label.
const InputField = ({
    label,
    type = "text",
    placeholder,
    value,
    onChange,
    name,
    id,
    autoComplete,
}) => {
    const generatedId = useId();
    const inputId = id || generatedId;

    return (
        <div className="mb-4">

            <label htmlFor={inputId} className="block text-sm font-medium text-gray-700 mb-2">
                {label}
            </label>

            <input
                id={inputId}
                type={type}
                name={name}
                placeholder={placeholder}
                value={value}
                onChange={onChange}
                autoComplete={autoComplete ?? (type === "email" ? "email" : undefined)}
                className="
                    w-full
                    px-4
                    py-3
                    border
                    border-gray-300
                    rounded-xl
                    outline-none
                    focus:ring-2
                    focus:ring-blue-500
                    focus:border-transparent
                    transition
                "
            />

        </div>
    )
}

export default InputField;
