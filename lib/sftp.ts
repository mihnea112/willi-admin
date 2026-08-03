'use server'

import SFTPClient from 'ssh2-sftp-client'

const sftpConfig: Record<string, unknown> = {
  host: process.env.SWISS_TIMING_HOST!,
  username: process.env.SWISS_TIMING_USER!,
  password: process.env.SWISS_TIMING_PASSWORD!,
  port: parseInt(process.env.SWISS_TIMING_PORT || '22'),
  readyTimeout: 60000,
  algorithms: {
    serverHostKey: ['ssh-rsa', 'ssh-dss', 'ecdsa-sha2-nistp256', 'ssh-ed25519'],
  },
}

console.log('SFTP Config:', {
  host: sftpConfig.host,
  username: sftpConfig.username,
  port: sftpConfig.port,
})

export async function listSFTPDirectory(path: string = '/') {
  const sftp = new SFTPClient()

  try {
    console.log(`Connecting to SFTP at ${sftpConfig.host}:${sftpConfig.port}...`)
    await sftp.connect(sftpConfig)
    console.log('Connected! Listing directory:', path)

    let files = await sftp.list(path)

    // Check if this is a session folder (contains directories)
    // If so, also list EVENT_LIST_TOTAL files from /FullVersion subfolder
    const hasSessionFolders = files.some(f => f.type === 'd' && f.name !== '.' && f.name !== '..')
    if (hasSessionFolders && files.some(f => f.type === 'd')) {
      try {
        const fullVersionPath = `${path}${path.endsWith('/') ? '' : '/'}FullVersion`
        console.log('Attempting to list FullVersion folder:', fullVersionPath)
        const fullVersionFiles = await sftp.list(fullVersionPath)

        // Filter to only EVENT_LIST_TOTAL files and replace regular files
        const eventListFiles = fullVersionFiles.filter(f => f.name.includes('EVENT_LIST_TOTAL'))
        if (eventListFiles.length > 0) {
          console.log(`Found ${eventListFiles.length} EVENT_LIST_TOTAL files in FullVersion`)
          files = eventListFiles
          path = fullVersionPath
        }
      } catch (e) {
        console.log('FullVersion folder not accessible, using regular files')
      }
    }

    console.log(`Found ${files.length} items in ${path}`)

    return files.map(f => ({
      name: f.name,
      type: f.type === 'd' ? 'directory' : 'file',
      size: f.size,
      modifyTime: f.modifyTime,
      path: `${path}${path.endsWith('/') ? '' : '/'}${f.name}`,
    }))
  } catch (error) {
    console.error('SFTP Connection Error:', {
      message: error instanceof Error ? error.message : String(error),
      host: sftpConfig.host,
      username: sftpConfig.username,
      port: sftpConfig.port,
      code: (error as any)?.code,
    })
    throw error
  } finally {
    try {
      await sftp.end()
    } catch (e) {
      console.error('Error closing connection:', e)
    }
  }
}

export async function getFileContent(filePath: string) {
  const sftp = new SFTPClient()

  try {
    await sftp.connect(sftpConfig)
    const content = await sftp.get(filePath)
    // Return as Buffer - don't convert to UTF-8 as it corrupts binary data
    return content
  } finally {
    await sftp.end()
  }
}

export async function getFileStats(filePath: string) {
  const sftp = new SFTPClient()

  try {
    await sftp.connect(sftpConfig)
    const stats = await (sftp as any).stat(filePath)

    // modifyTime is in seconds from Unix epoch, convert to milliseconds
    const modifyTimeMs = stats.modifyTime < 10000000000 ? stats.modifyTime * 1000 : stats.modifyTime

    return {
      size: stats.size,
      modifyTime: stats.modifyTime,
      modifyTimeISO: new Date(modifyTimeMs).toISOString(),
      accessTime: stats.accessTime,
    }
  } finally {
    await sftp.end()
  }
}

export async function watchFile(filePath: string, callback: (content: string) => void) {
  const sftp = new SFTPClient()
  let lastModified = 0

  try {
    await sftp.connect(sftpConfig)

    const interval = setInterval(async () => {
      try {
        // Get directory and find file
        const dir = filePath.substring(0, filePath.lastIndexOf('/'))
        const fileName = filePath.substring(filePath.lastIndexOf('/') + 1)

        const files = await sftp.list(dir)
        const file = files.find(f => f.name === fileName)

        if (file && file.modifyTime && file.modifyTime > lastModified) {
          lastModified = file.modifyTime
          const content = await sftp.get(filePath)
          callback(content.toString('utf-8'))
        }
      } catch (error) {
        console.error('Error checking file:', error)
      }
    }, 1000)

    return () => clearInterval(interval)
  } catch (error) {
    console.error('SFTP connection error:', error)
    throw error
  }
}
