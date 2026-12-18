import { InformationCircleIcon } from '@heroicons/react/24/outline';
import { Tooltip } from '@/components/ui/Tooltip';

export function InfoTip({ text }: { text: React.ReactNode }) {
  return (
    <Tooltip content={text}>
      <InformationCircleIcon className="h-3.5 w-3.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-help" />
    </Tooltip>
  );
}
