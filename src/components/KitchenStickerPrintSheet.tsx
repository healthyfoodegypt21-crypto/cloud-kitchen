import { KitchenSticker } from '@/lib/kitchen';

interface Props {
  stickers: KitchenSticker[];
}

function formatMacro(value: number | null) {
  return value === null ? '—' : `${value}g`;
}

function formatCalories(value: number | null) {
  return value === null ? '—' : `${value} kcal`;
}

export default function KitchenStickerPrintSheet({ stickers }: Props) {
  return (
    <div className="hidden print:block">
      <style media="print">{`
        @page {
          size: 50mm 100mm;
          margin: 0;
        }

        .kitchen-sticker-page {
          width: 50mm;
          height: 100mm;
          break-after: page;
          page-break-after: always;
        }

        .kitchen-sticker-page:last-child {
          break-after: auto;
          page-break-after: auto;
        }

        .kitchen-sticker-card {
          width: 50mm;
          height: 100mm;
          break-inside: avoid;
          page-break-inside: avoid;
        }
      `}</style>

      {stickers.map((sticker, index) => (
        <div key={`sticker-page-${sticker.key}-${index + 1}`} className="kitchen-sticker-page">
          <div className="kitchen-sticker-card flex flex-col justify-between border border-dashed border-[#D2D6C8] bg-white px-[3mm] py-[3mm] text-[#141714]">
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold leading-[1.25] break-words">{sticker.label}</h2>
            </div>

            <div className="grid gap-[2mm] rounded-md border border-[#E5E7DF] bg-[#FAFAF7] px-[2mm] py-[2mm] text-[12px]">
              <div>
                <p className="text-[#5C635A]">Calories</p>
                <p className="font-semibold">{formatCalories(sticker.calories)}</p>
            </div>
              <div>
                <p className="text-[#5C635A]">Protein</p>
                <p className="font-semibold">{formatMacro(sticker.protein)}</p>
              </div>
              <div>
                <p className="text-[#5C635A]">Carbs</p>
                <p className="font-semibold">{formatMacro(sticker.carbs)}</p>
              </div>
              <div>
                <p className="text-[#5C635A]">Fat</p>
                <p className="font-semibold">{formatMacro(sticker.fat)}</p>
              </div>
                {sticker.fiber !== null && sticker.fiber !== undefined && (
                  <div>
                    <p className="text-[#5C635A]">Fiber</p>
                    <p className="font-semibold">{formatMacro(sticker.fiber)}</p>
                  </div>
                )}
              </div>
          </div>
        </div>
      ))}
    </div>
  );
}