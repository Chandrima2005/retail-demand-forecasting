import numpy as np
import pandas as pd

from demand.monitor import PSI_LIMIT, check_error, psi


def test_psi_is_low_for_same_data_and_high_after_a_shift():
    rng = np.random.default_rng(0)
    reference = pd.Series(rng.normal(0, 1, 5000))
    assert psi(reference, pd.Series(rng.normal(0, 1, 5000))) < 0.02
    assert psi(reference, pd.Series(rng.normal(1, 1, 5000))) > PSI_LIMIT


def test_rising_error_raises_an_alert():
    good = pd.DataFrame({"fold": "2016-01-01", "units": [10, 10], "lightgbm": [9, 11]})
    bad = pd.DataFrame({"fold": "2016-02-01", "units": [10, 10], "lightgbm": [4, 16]})
    checks = check_error(pd.concat([good, bad]), "2016-02-01")
    alerts = {check["check"]: check["alert"] for check in checks}
    assert alerts == {"Forecast bias": False, "Forecast error (WAPE)": True}
