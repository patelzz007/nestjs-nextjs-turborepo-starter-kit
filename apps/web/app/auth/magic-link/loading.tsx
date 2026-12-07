import { AuthFormSkeleton } from "@/components/loading/auth-form-skeleton";
import { SIGN_IN_LOADING_LABELS } from "@/components/loading/loading-labels";
import * as React from "react";

import { WebLoginAuthLayout } from "../../../contexts/identity/components/login-auth-layout";

/** The sign-in form's fields: email and password (shown again if the link is refused). */
const SIGN_IN_FIELD_COUNT = 2;

/** `/auth/magic-link` while the page reads the link — the sign-in chrome around a form-shaped skeleton. */
export default function WebMagicLinkLoading(): React.JSX.Element {
	return (
		<WebLoginAuthLayout>
			<AuthFormSkeleton fields={SIGN_IN_FIELD_COUNT} labels={SIGN_IN_LOADING_LABELS} />
		</WebLoginAuthLayout>
	);
}
