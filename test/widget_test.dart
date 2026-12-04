import 'package:flutter_test/flutter_test.dart';
import 'package:devpulse_flutter_fixture/main.dart' as app;

void main() {
  testWidgets('fixture displays its label', (tester) async {
    app.main();
    await tester.pumpAndSettle();
    expect(find.text('DevPulse fixture'), findsOneWidget);
  });
}
