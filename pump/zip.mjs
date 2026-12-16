// Small, uncompressed ZIP using the standard ZIP32 format. No build-time tools/dependencies.
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i=0;i<8;i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}

// entries: [{name: 'folder/file.txt', bytes: Buffer}] -> Buffer holding the archive.
export function zip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const {name: path, bytes} of entries) {
    const name = Buffer.from(path);
    const checksum = crc32(bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50,0); header.writeUInt16LE(20,4);
    header.writeUInt16LE(33,12); // DOS date 1980-01-01, deterministic archive.
    header.writeUInt32LE(checksum,14); header.writeUInt32LE(bytes.length,18);
    header.writeUInt32LE(bytes.length,22); header.writeUInt16LE(name.length,26);
    local.push(header,name,bytes);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50,0); entry.writeUInt16LE(20,4); entry.writeUInt16LE(20,6);
    entry.writeUInt16LE(33,14); entry.writeUInt32LE(checksum,16);
    entry.writeUInt32LE(bytes.length,20); entry.writeUInt32LE(bytes.length,24);
    entry.writeUInt16LE(name.length,28); entry.writeUInt32LE(offset,42);
    central.push(entry,name); offset += header.length + name.length + bytes.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0); end.writeUInt16LE(entries.length,8); end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(directory.length,12); end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,directory,end]);
}
