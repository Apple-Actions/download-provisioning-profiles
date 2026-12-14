import {
  bundleIdsGetCollection,
  createClient,
  type Profile
} from 'appstore-connect-sdk'

type ProfileAttributes = NonNullable<Profile['attributes']>

type ActiveProfile = Profile & {attributes: ProfileAttributes}

function isActiveProfile(
  attributes: ProfileAttributes,
  type?: string
): boolean {
  return (
    attributes.profileState === 'ACTIVE' &&
    (type ? attributes.profileType === type : true)
  )
}

// Inputs are strings only, so the `bundle-id` input accepts several IDs
// separated by newlines and/or commas. Bundle IDs never contain either.
export function parseBundleIds(input: string): string[] {
  const ids = input
    .split(/[\n,]/)
    .map(id => id.trim())
    .filter(id => id.length > 0)
  return [...new Set(ids)]
}

export async function downloadActiveProvisioningProfiles(
  privateKey: string,
  issuerId: string,
  privateKeyId: string,
  bundleIds: string[],
  profileType?: string,
  warn: (message: string) => void = () => {}
): Promise<ActiveProfile[]> {
  if (bundleIds.length === 0) {
    throw new Error('At least one bundle id must be provided.')
  }

  const client = createClient({privateKey, issuerId, privateKeyId})

  const {data: response} = await bundleIdsGetCollection({
    client,
    throwOnError: true,
    query: {
      'filter[identifier]': bundleIds,
      include: ['profiles']
    }
  })

  const profiles: ActiveProfile[] = []
  const failures: string[] = []

  for (const bundleId of bundleIds) {
    // The identifier filter is not an exact match, so check it here.
    const bundles = response.data.filter(
      value => value.attributes?.identifier === bundleId
    )
    if (bundles.length <= 0) {
      failures.push(`No applications found with bundle id '${bundleId}'.`)
      continue
    }

    const profileIds = bundles
      .flatMap(bundle => bundle.relationships?.profiles?.data ?? [])
      .map(data => data.id)

    const found =
      response.included?.filter(
        (i): i is ActiveProfile =>
          i.type === 'profiles' &&
          profileIds.includes(i.id) &&
          i.attributes !== undefined &&
          isActiveProfile(i.attributes, profileType)
      ) ?? []

    if (found.length <= 0) {
      failures.push(
        `Unable to find 'ACTIVE' profiles for bundleId '${bundleId}'.`
      )
      continue
    }

    for (const profile of found) {
      if (!profiles.some(existing => existing.id === profile.id)) {
        profiles.push(profile)
      }
    }
  }

  if (profiles.length <= 0) {
    throw new Error(failures.join(' '))
  }

  for (const failure of failures) {
    warn(failure)
  }

  return profiles
}
