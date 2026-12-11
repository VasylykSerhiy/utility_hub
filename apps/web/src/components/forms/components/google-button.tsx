import { useState } from 'react';

import { Button } from '@workspace/ui/components/button';
import GoogleIcon from '@workspace/ui/components/icons/google';
import { toast } from 'sonner';

import { Routes } from '@/constants/router';
import { authClient } from '@/lib/auth-client';

const GoogleButton = () => {
  const [isLoading, setIsLoading] = useState(false);

  const signInWithGoogle = async () => {
    setIsLoading(true);
    try {
      const { error } = await authClient.signIn.social({
        provider: 'google',
        callbackURL: `${window.location.origin}${Routes.DASHBOARD}`,
        errorCallbackURL: `${window.location.origin}/auth/error`,
      });
      if (error) {
        toast.error(error.message ?? 'Error signing in with Google');
        setIsLoading(false);
      }
    } catch (_error) {
      toast('Error signing in with Google', { duration: 1000 });
      setIsLoading(false);
    }
  };

  return (
    <Button variant='outline' type='button' disabled={isLoading} onClick={signInWithGoogle}>
      <GoogleIcon />
      Google
    </Button>
  );
};

export default GoogleButton;
