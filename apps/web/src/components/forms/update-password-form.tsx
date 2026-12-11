'use client';

import { type HTMLAttributes, useState } from 'react';

import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@workspace/ui/components/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@workspace/ui/components/form';
import { PasswordInput } from '@workspace/ui/components/password-input';
import { cn } from '@workspace/ui/lib/utils';
import { type UserUpdatePassword, userUpdatePassword } from '@workspace/utils';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';

import { Routes } from '@/constants/router';
import { authClient } from '@/lib/auth-client';

interface UpdatePasswordFormProps extends HTMLAttributes<HTMLFormElement> {}

export function UpdatePasswordForm({ className, ...props }: UpdatePasswordFormProps) {
  const [isLoading, setIsLoading] = useState(false);
  const { push } = useRouter();
  const token = useSearchParams().get('token');

  const form = useForm<UserUpdatePassword>({
    resolver: zodResolver(userUpdatePassword),
    defaultValues: { password: '' },
  });

  const onSubmit = async ({ password }: UserUpdatePassword) => {
    setIsLoading(true);

    try {
      if (!token) throw new Error('The reset link is invalid or has expired');
      const { error } = await authClient.resetPassword({ newPassword: password, token });
      if (error) throw new Error(error.message ?? 'An error occurred');
      push(Routes.SIGN_IN);
    } catch (error: unknown) {
      form.setError('password', {
        message: error instanceof Error ? error.message : 'An error occurred',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className={cn('grid gap-2', className)}
        {...props}
      >
        <FormField
          control={form.control}
          name='password'
          render={({ field }) => (
            <FormItem>
              <FormLabel>Password</FormLabel>
              <FormControl>
                <PasswordInput placeholder='********' {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button className='mt-2' isLoading={isLoading}>
          Update
        </Button>
      </form>
    </Form>
  );
}
