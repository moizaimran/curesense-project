import { useId, useState } from "react";

// Password field with a show/hide toggle. The label is linked to the input
// (htmlFor/id) for screen readers, and autoComplete lets password managers
// fill it ("current-password" to sign in, "new-password" when creating one).
const PasswordInput = ({
    label = "Password",
    placeholder = "Enter your password",
    value,
    onChange,
    id,
    autoComplete = "current-password",
}) => {

    const [showPassword, setShowPassword] = useState(false);
    const generatedId = useId();
    const inputId = id || generatedId;


    return (
        <div className="mb-4">

            <label htmlFor={inputId} className="block text-sm font-medium text-gray-700 mb-2">
                {label}
            </label>


            <div className="relative">

                <input
                    id={inputId}
                    type={showPassword ? "text" : "password"}
                    placeholder={placeholder}
                    value={value}
                    onChange={onChange}
                    autoComplete={autoComplete}
                    className="
                        w-full
                        px-4
                        py-3
                        pr-12
                        border
                        border-gray-300
                        rounded-xl
                        outline-none
                        focus:ring-2
                        focus:ring-blue-500
                        focus:border-transparent
                    "
                />


                <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    aria-controls={inputId}
                    className="
                        absolute
                        right-4
                        top-1/2
                        -translate-y-1/2
                        text-gray-500
                        hover:text-blue-600
                    "
                >
                    {showPassword ? "Hide" : "Show"}
                </button>


            </div>

        </div>
    )
}


export default PasswordInput;
