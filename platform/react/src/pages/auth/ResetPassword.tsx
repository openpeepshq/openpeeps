import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Label, Toast } from '@openpeepshq/react-ui';
import { useT } from '../../index';
import { AuthLayout } from '../../components';
import { useResetPassword } from '../../hooks';
import { apiErrorMessage } from '../../lib/apiErrorMessage';

export function ResetPassword() {
  const t = useT();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { resetPassword } = useResetPassword(token);

  useEffect(() => {
    // Token arrives as `#token=...` in the URL hash.
    setToken(window.location.hash.replace(/^#token=/, ''));
  }, []);

  const handleSubmit = async () => {
    setError(null);
    try {
      await resetPassword({ password });
      navigate('/auth/login');
    } catch (err) {
      setError(apiErrorMessage(err, t));
    }
  };

  return (
    <AuthLayout navigate={(url) => void navigate(url)}>
      <form
        className="text-token flex h-fit flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <h2 className="text-xl">
          {t('auth.resetPassword.heading', { defaultValue: 'Reset Password' })}
        </h2>

        <Label
          title={t('auth.resetPassword.newPassword', {
            defaultValue: 'New Password',
          })}
        >
          <Input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            type="password"
          />
        </Label>

        <Label
          title={t('auth.resetPassword.confirmPassword', {
            defaultValue: 'Confirm Password',
          })}
        >
          <Input
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            type="password"
          />
        </Label>

        {error && (
          <Toast variant="error" onDismiss={() => setError(null)}>
            {error}
          </Toast>
        )}

        <Button
          title={t('auth.resetPassword.heading', {
            defaultValue: 'Reset Password',
          })}
          disabled={confirmPassword !== password || password.length === 0}
          variant="default"
          action={handleSubmit}
          className="w-full"
        >
          {t('auth.resetPassword.submitButton', { defaultValue: 'Submit' })}
        </Button>
      </form>
    </AuthLayout>
  );
}
