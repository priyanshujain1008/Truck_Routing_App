export const isLowEndDevice = (): boolean => {
  if (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4) {
    return true;
  }
  if ((navigator as any).deviceMemory && (navigator as any).deviceMemory < 4) {
    return true;
  }
  return false;
};

export const getPerformanceSettings = () => {
  const lowEnd = isLowEndDevice();
  return {
    enable3DTruck: !lowEnd,
    enableShadows: !lowEnd,
    mapQuality: lowEnd ? 'low' : 'high',
  };
};