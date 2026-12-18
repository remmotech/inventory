import { Form, Head } from '@inertiajs/react';
import InputError from '@/components/input-error';
import PasswordInput from '@/components/password-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';

type Props = {
    name: string;
    email: string;
    passwordRules: string;
};

/** First sign-in after an invite: replace the one-time username and password with your own. */
export default function SetupAccount({ name, email, passwordRules }: Props) {
    return (
        <>
            <Head title="Set up your account" />
            <Form
                action="/welcome/setup"
                method="post"
                resetOnSuccess={['password', 'password_confirmation']}
                disableWhileProcessing
                className="flex flex-col gap-6"
            >
                {({ processing, errors }) => (
                    <>
                        <p className="text-sm text-muted-foreground">
                            Signed in as <strong>{email}</strong>. Choose the
                            username and password you’ll use from now on. The
                            one-time details from the email stop working.
                        </p>

                        <div className="grid gap-6">
                            <div className="grid gap-2">
                                <Label htmlFor="name">Your name</Label>
                                <Input
                                    id="name"
                                    name="name"
                                    defaultValue={name}
                                    required
                                    autoComplete="name"
                                    tabIndex={1}
                                />
                                <InputError message={errors.name} />
                            </div>

                            <div className="grid gap-2">
                                <Label htmlFor="username">Username</Label>
                                <Input
                                    id="username"
                                    name="username"
                                    required
                                    autoFocus
                                    autoComplete="username"
                                    autoCapitalize="none"
                                    autoCorrect="off"
                                    spellCheck={false}
                                    minLength={3}
                                    maxLength={30}
                                    placeholder="e.g. shiya"
                                    tabIndex={2}
                                />
                                <p className="text-xs text-muted-foreground">
                                    3–30 letters, numbers, dots, dashes or
                                    underscores. You can also always sign in
                                    with your email.
                                </p>
                                <InputError message={errors.username} />
                            </div>

                            <div className="grid gap-2">
                                <Label htmlFor="password">New password</Label>
                                <PasswordInput
                                    id="password"
                                    name="password"
                                    required
                                    autoComplete="new-password"
                                    passwordrules={passwordRules}
                                    tabIndex={3}
                                />
                                <InputError message={errors.password} />
                            </div>

                            <div className="grid gap-2">
                                <Label htmlFor="password_confirmation">
                                    Confirm new password
                                </Label>
                                <PasswordInput
                                    id="password_confirmation"
                                    name="password_confirmation"
                                    required
                                    autoComplete="new-password"
                                    passwordrules={passwordRules}
                                    tabIndex={4}
                                />
                                <InputError
                                    message={errors.password_confirmation}
                                />
                            </div>

                            <Button
                                type="submit"
                                className="mt-2 w-full"
                                tabIndex={5}
                            >
                                {processing && <Spinner />}
                                Save and continue
                            </Button>
                        </div>
                    </>
                )}
            </Form>
        </>
    );
}

SetupAccount.layout = {
    title: 'Set up your account',
    description: 'Welcome! Pick your own username and password.',
};
