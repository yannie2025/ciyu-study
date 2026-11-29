#import <AppKit/AppKit.h>
#import <PDFKit/PDFKit.h>
#import <Vision/Vision.h>

static int fail(NSString *message) {
    fprintf(stderr, "%s\n", (message ?: @"本机文字识别暂不可用，请重试。").UTF8String);
    return 1;
}

static NSArray *recognizeCGImage(CGImageRef image, NSString **errorOut) {
    VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
    request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
    NSArray *languages = [VNRecognizeTextRequest supportedRecognitionLanguagesForTextRecognitionLevel:
        request.recognitionLevel revision:request.revision error:NULL];
    request.recognitionLanguages = [languages containsObject:@"zh-Hans"] ? @[@"zh-Hans", @"en-US"] : @[@"en-US"];
    if (@available(macOS 13.0, *)) {
        request.automaticallyDetectsLanguage = YES;
    }
    request.usesLanguageCorrection = YES;
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:image options:@{}];
    NSError *error = nil;
    if (![handler performRequests:@[request] error:&error]) {
        if (errorOut) *errorOut = error.localizedDescription ?: @"文字识别失败。";
        return nil;
    }
    NSMutableArray *lines = [NSMutableArray array];
    for (VNRecognizedTextObservation *observation in request.results) {
        VNRecognizedText *text = [observation topCandidates:1].firstObject;
        if (text.string.length) [lines addObject:text.string];
    }
    return lines;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc == 2 && strcmp(argv[1], "--image") == 0) {
            NSData *inputData = [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
            if (!inputData.length) return fail(@"未接收到图片数据。");
            NSImage *nsImage = [[NSImage alloc] initWithData:inputData];
            if (!nsImage) return fail(@"无法解析图片格式。");
            NSRect imageBounds = {NSZeroPoint, nsImage.size};
            CGImageRef cgImage = [nsImage CGImageForProposedRect:&imageBounds context:nil hints:nil];
            if (!cgImage) return fail(@"无法转换图片用于识别。");
            NSString *errMsg = nil;
            NSArray *lines = recognizeCGImage(cgImage, &errMsg);
            if (!lines) return fail(errMsg);
            NSData *json = [NSJSONSerialization dataWithJSONObject:lines options:0 error:nil];
            if (!json) return fail(@"无法返回识别结果。");
            [[NSFileHandle fileHandleWithStandardOutput] writeData:json];
            return 0;
        }

        if (argc != 3) return fail(@"缺少要识别的页码。");
        PDFDocument *document = [[PDFDocument alloc] initWithData:
            [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile]];
        NSInteger first = atol(argv[1]), last = atol(argv[2]);
        if (!document || first < 1 || last < first || last > document.pageCount) {
            return fail(@"无法读取对应的 PDF 页面。");
        }

        NSMutableArray *pages = [NSMutableArray array];
        for (NSInteger number = first; number <= last; number++) {
            @autoreleasepool {
                PDFPage *page = [document pageAtIndex:number - 1];
                NSImage *thumbnail = [page thumbnailOfSize:NSMakeSize(2000, 2800) forBox:kPDFDisplayBoxCropBox];
                NSRect imageBounds = {NSZeroPoint, thumbnail.size};
                CGImageRef image = [thumbnail CGImageForProposedRect:&imageBounds context:nil hints:nil];
                if (!image) return fail(@"无法渲染 PDF 页面。");

                NSString *errMsg = nil;
                NSArray *lines = recognizeCGImage(image, &errMsg);
                if (!lines) return fail(errMsg);
                [pages addObject:lines];
            }
        }
        NSData *json = [NSJSONSerialization dataWithJSONObject:pages options:0 error:nil];
        if (!json) return fail(@"无法返回识别结果。");
        [[NSFileHandle fileHandleWithStandardOutput] writeData:json];
    }
    return 0;
}
