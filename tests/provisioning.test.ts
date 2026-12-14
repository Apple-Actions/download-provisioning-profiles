import {beforeEach, describe, expect, it, vi} from 'vitest'
import {bundleIdsGetCollection, createClient} from 'appstore-connect-sdk'
import {
  downloadActiveProvisioningProfiles,
  parseBundleIds
} from '../src/provisioning'

vi.mock('appstore-connect-sdk', () => ({
  createClient: vi.fn(() => ({})),
  bundleIdsGetCollection: vi.fn()
}))

const getCollection = vi.mocked(bundleIdsGetCollection)
const makeClient = vi.mocked(createClient)

const bundleId = 'com.example.app'

function profile(
  id: string,
  attributes: {
    profileState?: string
    profileType?: string
    platform?: string
    name?: string
    uuid?: string
  }
) {
  return {
    type: 'profiles' as const,
    id,
    attributes: {
      profileState: 'ACTIVE',
      profileType: 'IOS_APP_STORE',
      name: `Profile ${id}`,
      uuid: `uuid-${id}`,
      ...attributes
    }
  }
}

function response(options: {
  data?: Array<{
    attributes?: {identifier?: string}
    relationships?: {profiles?: {data: Array<{id: string}>}}
  }>
  included?: Array<ReturnType<typeof profile>>
}) {
  return {
    data: {
      data: options.data ?? [],
      included: options.included
    }
  }
}

beforeEach(() => {
  getCollection.mockReset()
  makeClient.mockClear()
})

describe('downloadActiveProvisioningProfiles', () => {
  it('throws when no applications are found', async () => {
    getCollection.mockResolvedValue(response({data: []}) as never)
    await expect(
      downloadActiveProvisioningProfiles('key', 'issuer', 'keyId', [bundleId])
    ).rejects.toThrow(`No applications found with bundle id '${bundleId}'.`)
  })

  it('throws when identifier filter only returns other apps', async () => {
    getCollection.mockResolvedValue(
      response({
        data: [
          {
            attributes: {identifier: 'com.other.app'},
            relationships: {profiles: {data: [{id: 'p1'}]}}
          }
        ],
        included: [profile('p1', {})]
      }) as never
    )
    await expect(
      downloadActiveProvisioningProfiles('key', 'issuer', 'keyId', [bundleId])
    ).rejects.toThrow(`No applications found with bundle id '${bundleId}'.`)
  })

  it('filters out INACTIVE profiles', async () => {
    getCollection.mockResolvedValue(
      response({
        data: [
          {
            attributes: {identifier: bundleId},
            relationships: {
              profiles: {data: [{id: 'active'}, {id: 'inactive'}]}
            }
          }
        ],
        included: [
          profile('active', {profileState: 'ACTIVE'}),
          profile('inactive', {profileState: 'INACTIVE'})
        ]
      }) as never
    )
    const profiles = await downloadActiveProvisioningProfiles(
      'key',
      'issuer',
      'keyId',
      [bundleId]
    )
    expect(profiles.map(p => p.id)).toEqual(['active'])
  })

  it('keeps only matching profileType when provided', async () => {
    getCollection.mockResolvedValue(
      response({
        data: [
          {
            attributes: {identifier: bundleId},
            relationships: {
              profiles: {data: [{id: 'dev'}, {id: 'store'}]}
            }
          }
        ],
        included: [
          profile('dev', {profileType: 'IOS_APP_DEVELOPMENT'}),
          profile('store', {profileType: 'IOS_APP_STORE'})
        ]
      }) as never
    )
    const profiles = await downloadActiveProvisioningProfiles(
      'key',
      'issuer',
      'keyId',
      [bundleId],
      'IOS_APP_DEVELOPMENT'
    )
    expect(profiles.map(p => p.id)).toEqual(['dev'])
  })

  it('throws when profileType matches nothing / all inactive', async () => {
    getCollection.mockResolvedValue(
      response({
        data: [
          {
            attributes: {identifier: bundleId},
            relationships: {profiles: {data: [{id: 'store'}]}}
          }
        ],
        included: [profile('store', {profileType: 'IOS_APP_STORE'})]
      }) as never
    )
    await expect(
      downloadActiveProvisioningProfiles(
        'key',
        'issuer',
        'keyId',
        [bundleId],
        'IOS_APP_DEVELOPMENT'
      )
    ).rejects.toThrow(
      `Unable to find 'ACTIVE' profiles for bundleId '${bundleId}'.`
    )
  })

  it('returns ACTIVE profiles linked on the bundle id', async () => {
    getCollection.mockResolvedValue(
      response({
        data: [
          {
            attributes: {identifier: bundleId},
            relationships: {
              profiles: {data: [{id: 'p1'}, {id: 'p2'}]}
            }
          }
        ],
        included: [
          profile('p1', {profileState: 'ACTIVE'}),
          profile('p2', {profileState: 'ACTIVE'})
        ]
      }) as never
    )
    const profiles = await downloadActiveProvisioningProfiles(
      'key',
      'issuer',
      'keyId',
      [bundleId]
    )
    expect(profiles.map(p => p.id)).toEqual(['p1', 'p2'])
    expect(createClient).toHaveBeenCalledWith({
      privateKey: 'key',
      issuerId: 'issuer',
      privateKeyId: 'keyId'
    })
  })

  it('excludes included profiles not in relationship ids', async () => {
    getCollection.mockResolvedValue(
      response({
        data: [
          {
            attributes: {identifier: bundleId},
            relationships: {profiles: {data: [{id: 'linked'}]}}
          }
        ],
        included: [profile('linked', {}), profile('orphan', {name: 'Orphan'})]
      }) as never
    )
    const profiles = await downloadActiveProvisioningProfiles(
      'key',
      'issuer',
      'keyId',
      [bundleId]
    )
    expect(profiles.map(p => p.id)).toEqual(['linked'])
  })

  it('throws when no bundle ids are given', async () => {
    await expect(
      downloadActiveProvisioningProfiles('key', 'issuer', 'keyId', [])
    ).rejects.toThrow('At least one bundle id must be provided.')
    expect(getCollection).not.toHaveBeenCalled()
  })

  it('returns profiles for several bundle ids from one request', async () => {
    const widget = 'com.example.app.widget'
    getCollection.mockResolvedValue(
      response({
        data: [
          {
            attributes: {identifier: bundleId},
            relationships: {profiles: {data: [{id: 'app'}]}}
          },
          {
            attributes: {identifier: widget},
            relationships: {profiles: {data: [{id: 'widget'}]}}
          }
        ],
        included: [profile('app', {}), profile('widget', {})]
      }) as never
    )
    const warn = vi.fn()
    const profiles = await downloadActiveProvisioningProfiles(
      'key',
      'issuer',
      'keyId',
      [bundleId, widget],
      undefined,
      warn
    )
    expect(profiles.map(p => p.id)).toEqual(['app', 'widget'])
    expect(getCollection).toHaveBeenCalledTimes(1)
    expect(getCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({
          'filter[identifier]': [bundleId, widget]
        })
      })
    )
    expect(warn).not.toHaveBeenCalled()
  })

  it('warns and continues when some bundle ids have no profiles', async () => {
    const clip = 'com.example.app.Clip'
    const missing = 'com.example.app.missing'
    getCollection.mockResolvedValue(
      response({
        data: [
          {
            attributes: {identifier: bundleId},
            relationships: {profiles: {data: [{id: 'app'}]}}
          },
          {
            attributes: {identifier: clip},
            relationships: {profiles: {data: [{id: 'clip'}]}}
          }
        ],
        included: [
          profile('app', {}),
          profile('clip', {profileState: 'INACTIVE'})
        ]
      }) as never
    )
    const warn = vi.fn()
    const profiles = await downloadActiveProvisioningProfiles(
      'key',
      'issuer',
      'keyId',
      [bundleId, clip, missing],
      undefined,
      warn
    )
    expect(profiles.map(p => p.id)).toEqual(['app'])
    expect(warn.mock.calls).toEqual([
      [`Unable to find 'ACTIVE' profiles for bundleId '${clip}'.`],
      [`No applications found with bundle id '${missing}'.`]
    ])
  })

  it('throws listing every bundle id when none have profiles', async () => {
    const other = 'com.example.other'
    getCollection.mockResolvedValue(response({data: []}) as never)
    await expect(
      downloadActiveProvisioningProfiles('key', 'issuer', 'keyId', [
        bundleId,
        other
      ])
    ).rejects.toThrow(
      `No applications found with bundle id '${bundleId}'. No applications found with bundle id '${other}'.`
    )
  })
})

describe('parseBundleIds', () => {
  it('accepts a single id', () => {
    expect(parseBundleIds('com.example.app')).toEqual(['com.example.app'])
  })

  it('splits on newlines and commas, trimming and dropping blanks', () => {
    expect(
      parseBundleIds(
        '\n com.example.app\ncom.example.app.widget, com.example.app.Clip ,\n\n'
      )
    ).toEqual([
      'com.example.app',
      'com.example.app.widget',
      'com.example.app.Clip'
    ])
  })

  it('removes duplicates', () => {
    expect(parseBundleIds('a.b\na.b, c.d')).toEqual(['a.b', 'c.d'])
  })

  it('returns an empty list for blank input', () => {
    expect(parseBundleIds('  \n , ')).toEqual([])
  })
})
