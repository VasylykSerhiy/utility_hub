'use client';

import type { IElectricityType, LastReading } from '@workspace/types';
import { Button } from '@workspace/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@workspace/ui/components/card';
import { Skeleton } from '@workspace/ui/components/skeleton';
import {
  formatCurrencySymbol,
  getElectricityMeterLabel,
  isSingleElectricity,
} from '@workspace/utils';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';

import { Routes } from '@/constants/router';
import { getProperty, getPropertyLastTariff, useDeleteProperty } from '@/hooks/use-property';
import PropertyLastMonthDetail from '@/modules/property/property-last-month-detail';
import { useModalStore } from '@/stores/use-modal-state';

const PropertyHeader = ({
  id,
  canEdit = true,
  isLoadingRole = false,
}: {
  id: string;
  canEdit?: boolean;
  /** UA: Чи ще завантажується роль (не показувати view-only і не кнопки). EN: Role still loading (hide view-only and edit buttons). */
  isLoadingRole?: boolean;
}) => {
  const { data, isLoading } = getProperty(id);
  const { data: lastTariff } = getPropertyLastTariff({ id });
  const { mutate: deleteProperty, isPending } = useDeleteProperty();
  const { push } = useRouter();
  const { openModal, closeModal } = useModalStore(s => ({
    openModal: s.openModal,
    closeModal: s.closeModal,
  }));

  const { t } = useTranslation();

  if (!data && !isLoading) {
    return null;
  }

  const showViewOnlyBadge = !isLoadingRole && canEdit === false;
  const showEditActions = !isLoadingRole && canEdit === true;

  return (
    <Card>
      <CardHeader className='flex items-center justify-between'>
        <div className='flex items-center gap-2'>
          <CardTitle className='text-lg font-semibold'>
            {isLoading ? <Skeleton className='h-7 w-20' /> : data?.name}
          </CardTitle>
          {showViewOnlyBadge && (
            <span className='rounded-md bg-muted px-2 py-0.5 text-muted-foreground text-xs'>
              {t('PROPERTY.VIEW_ONLY')}
            </span>
          )}
        </div>
        {showEditActions && (
          <Button
            onClick={() =>
              openModal('alertModal', {
                title: t('MODALS.ALERT.TITLE.REMOVE_PROPERTY'),
                message: t('MODALS.ALERT.MESSAGE.REMOVE_PROPERTY'),
                actions: [
                  {
                    children: t('BUTTONS.DELETE'),
                    variant: 'destructive',
                    isLoading: isPending,
                    onClick: async () => {
                      await deleteProperty(id, {
                        onSuccess: () => {
                          closeModal();
                          push(Routes.PROPERTY);
                        },
                      });
                    },
                  },
                  {
                    children: t('BUTTONS.CANCEL'),
                    disabled: isPending,
                    onClick: closeModal,
                  },
                ],
              })
            }
            variant='destructive'
          >
            {t('BUTTONS.DELETE')}
          </Button>
        )}
      </CardHeader>
      <div className='grid grid-cols-1 md:grid-cols-2'>
        <div className='relative'>
          <PropertyLastMonthDetail
            lastReading={data?.lastReading as LastReading}
            isLoading={isLoading}
          />
          <div className='bg-border absolute right-0 top-0 h-full w-[1px] max-md:hidden' />
        </div>

        <CardContent className='flex flex-col justify-between'>
          <div>
            <p className='text-lg font-medium'>{t('TARIFF')}:</p>
            <div className='mb-2'>
              {isLoading ? (
                <Skeleton className='h-5 w-20' />
              ) : (
                getElectricityMeterLabel(data?.electricityType as IElectricityType)
              )}
            </div>
            <div>
              {[
                ...(isSingleElectricity(data?.electricityType as IElectricityType)
                  ? [
                      {
                        label: t('ELECTRICITY'),
                        value: formatCurrencySymbol(lastTariff?.tariffs?.electricity.single),
                      },
                    ]
                  : [
                      {
                        label: t('ELECTRICITY_DAY'),
                        value: formatCurrencySymbol(lastTariff?.tariffs?.electricity.day),
                      },
                      {
                        label: t('ELECTRICITY_NIGHT'),
                        value: formatCurrencySymbol(lastTariff?.tariffs?.electricity.night),
                      },
                    ]),
                {
                  label: t('WATER'),
                  value: formatCurrencySymbol(lastTariff?.tariffs?.water),
                },
                {
                  label: t('GAS'),
                  value: formatCurrencySymbol(lastTariff?.tariffs?.gas),
                },
                {
                  label: t('INTERNET'),
                  value: formatCurrencySymbol(lastTariff?.fixedCosts?.internet),
                },
                {
                  label: t('MAINTENANCE'),
                  value: formatCurrencySymbol(lastTariff?.fixedCosts?.maintenance),
                },
                {
                  label: t('GAS_DELIVERY'),
                  value: formatCurrencySymbol(lastTariff?.fixedCosts?.gas_delivery),
                },
              ].map(item => (
                <div key={item.label} className='mt-2 flex gap-2'>
                  <span>{item.label}:</span>
                  <span>{item?.value ?? '-'} </span>
                </div>
              ))}
            </div>
          </div>
          {showEditActions && (
            <div className='mt-4 grid grid-cols-1 gap-2 md:grid-cols-2'>
              <Button className='w-full' onClick={() => openModal('changeTariff', { id })}>
                {t('BUTTONS.CHANGE_TARIFF')}
              </Button>
              <Button onClick={() => openModal('createMeter', { id })} className='w-full'>
                {t('BUTTONS.ADD_METER')}
              </Button>
            </div>
          )}
        </CardContent>
      </div>
    </Card>
  );
};

export default PropertyHeader;
