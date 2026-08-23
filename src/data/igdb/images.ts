export type IgdbImageSize = 'cover_small' | 'cover_small_2x' | 'cover_big' | 'cover_big_2x'

export function igdbImageUrl(
  imageId: string | undefined,
  size: IgdbImageSize = 'cover_big',
): string | undefined {
  return imageId
    ? `https://images.igdb.com/igdb/image/upload/t_${size}/${imageId}.jpg`
    : undefined
}

export function igdbCoverSrcSet(imageId: string | undefined): string | undefined {
  if (!imageId) return undefined
  return [
    `${igdbImageUrl(imageId, 'cover_small')} 90w`,
    `${igdbImageUrl(imageId, 'cover_small_2x')} 180w`,
    `${igdbImageUrl(imageId, 'cover_big')} 264w`,
    `${igdbImageUrl(imageId, 'cover_big_2x')} 528w`,
  ].join(', ')
}
