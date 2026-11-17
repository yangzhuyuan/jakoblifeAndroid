import com.yucheng.ycbtsdk.core.DataUnpack;
import java.util.List;
import java.util.Map;

// Synthetic packets only; verifies the bundled SDK parser, not the device's type-5 format.
public class VerifyPpgSampleType {
    public static void main(String[] args) {
        byte[] known = {0, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0};
        Map<?, ?> supported = DataUnpack.unpackMulPhotoelectricWaveform(known);
        if (((List<?>) supported.get("data")).size() != 3) {
            throw new AssertionError("Type 0 control packet was not decoded");
        }
        byte[] unknown = known.clone();
        unknown[0] = 5;
        Map<?, ?> unsupported = DataUnpack.unpackMulPhotoelectricWaveform(unknown);
        for (String key : new String[]{"green", "ir", "red", "data"}) {
            if (!((List<?>) unsupported.get(key)).isEmpty()) {
                throw new AssertionError("Unexpected type 5 decoder: " + key);
            }
        }
        System.out.println("Type 0 control: " + supported);
        System.out.println("Type 5 with non-empty payload: " + unsupported);
        System.out.println("Confirmed: bundled SDK leaves type 5 channels empty before the JS bridge.");
    }
}
