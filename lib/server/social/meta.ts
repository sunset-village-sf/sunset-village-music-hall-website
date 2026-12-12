// Posting to the venue's Facebook Page and Instagram (Business account linked
// to that Page), through Meta's Graph API.
//
// Needs, in Vercel env (production):
//   META_PAGE_ID        the Facebook Page's id
//   META_PAGE_TOKEN     a long-lived Page access token (pages_manage_posts,
//                       instagram_basic, instagram_content_publish)
//   META_IG_USER_ID     the Instagram Business account id linked to the Page
// Without them nothing is posted: the admin and the team emails carry the
// image and caption for posting by hand.
//
// Instagram needs a public JPEG URL (images are stored in Vercel Blob first).

import 'server-only'

const API = 'https://graph.facebook.com/v21.0'

export const hasMeta = () =>
  Boolean(process.env.META_PAGE_ID && process.env.META_PAGE_TOKEN && process.env.META_IG_USER_ID)

async function graph<T>(path: string, params: Record<string, string>, method: 'GET' | 'POST' = 'POST'): Promise<T> {
  const body = new URLSearchParams({ ...params, access_token: process.env.META_PAGE_TOKEN! })
  const res = await fetch(method === 'GET' ? `${API}${path}?${body}` : `${API}${path}`, {
    method,
    ...(method === 'POST' && { body }),
  })
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } }
  if (!res.ok || data.error) throw new Error(data.error?.message ?? `Meta answered ${res.status}`)
  return data
}

async function postInstagram(imageUrl: string, caption: string) {
  const ig = process.env.META_IG_USER_ID!
  const { id: container } = await graph<{ id: string }>(`/${ig}/media`, { image_url: imageUrl, caption })
  // Instagram fetches and checks the image first; publishing before it's ready fails.
  for (let i = 0; i < 10; i++) {
    const { status_code } = await graph<{ status_code: string }>(`/${container}`, { fields: 'status_code' }, 'GET')
    if (status_code === 'FINISHED') break
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error('Instagram couldn’t use the image')
    await new Promise((r) => setTimeout(r, 2000))
  }
  const { id } = await graph<{ id: string }>(`/${ig}/media_publish`, { creation_id: container })
  return id
}

async function postFacebook(imageUrl: string, caption: string) {
  const { id, post_id } = await graph<{ id: string; post_id?: string }>(`/${process.env.META_PAGE_ID}/photos`, {
    url: imageUrl,
    caption,
  })
  return post_id ?? id
}

export interface Published {
  instagram?: string
  facebook?: string
  errors: string[]
}

/** Post the photo to both. Each can fail on its own; the errors say which. */
export async function publishPhoto(imageUrl: string, caption: string): Promise<Published> {
  const out: Published = { errors: [] }
  await Promise.all([
    postInstagram(imageUrl, caption).then(
      (id) => (out.instagram = id),
      (e) => out.errors.push(`Instagram: ${(e as Error).message}`),
    ),
    postFacebook(imageUrl, caption).then(
      (id) => (out.facebook = id),
      (e) => out.errors.push(`Facebook: ${(e as Error).message}`),
    ),
  ])
  return out
}
