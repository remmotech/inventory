/**
 * Make a phone photo small enough to upload quickly: at most `max` pixels on the long side,
 * as a JPEG. Falls back to the original file if the browser can't read it.
 */
export async function shrinkImage(file: File, max = 1600): Promise<File> {
    if (!file.type.startsWith('image/') || file.type === 'image/gif') {
        return file;
    }

    try {
        const bmp = await createImageBitmap(file);
        const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bmp.width * scale));
        canvas.height = Math.max(1, Math.round(bmp.height * scale));
        canvas
            .getContext('2d')
            ?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        bmp.close();

        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.85),
        );

        if (!blob || blob.size >= file.size) {
            return file;
        }

        return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', {
            type: 'image/jpeg',
        });
    } catch {
        return file;
    }
}
